"""Keep trying to get an Oracle Cloud Always Free VM until one is created.

Oracle's Singapore region often answers "Out of capacity" for the free shapes.
Windows Task Scheduler runs this every few minutes; once a VM exists it writes
a result file and every later run exits at once.

Only Always Free shapes are ever requested, so this cannot create anything
billable. Credentials come from ~/.oci/config (outside Git); nothing secret is
printed or written by this script.

    python grab_instance.py            # one attempt (what the scheduler runs)
    python grab_instance.py --dry-run  # check setup, create nothing
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import oci

STATE_DIR = Path.home() / ".oci" / "finance-home-grab"
RESULT_FILE = STATE_DIR / "result.json"
LOG_FILE = STATE_DIR / "attempts.log"
NAME = "finance-home-api"
VCN_NAME = "finance-home-vcn"
SSH_PUBLIC_KEY = Path.home() / ".ssh" / "finance-home-oracle.pub"

# Always Free shapes only. A1.Flex: up to 4 OCPU / 24 GB free; we ask for 1/6.
SHAPES = [
    {"shape": "VM.Standard.A1.Flex", "ocpus": 1, "memory_gb": 6},
    {"shape": "VM.Standard.E2.1.Micro"},
]
OPEN_TCP_PORTS = (22, 80, 443)


def log(message: str) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    line = f"{datetime.now(timezone.utc).isoformat(timespec='seconds')} {message}"
    print(line)
    with LOG_FILE.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def first(items, predicate=lambda _: True):
    return next((item for item in items if predicate(item)), None)


def ensure_network(network, compartment: str, dry_run: bool) -> str | None:
    """Return a public subnet id, creating VCN, gateway and rules if missing."""
    vcns = network.list_vcns(compartment, lifecycle_state="AVAILABLE").data
    vcn = first(vcns, lambda item: item.display_name == VCN_NAME)
    if dry_run and vcn is None:
        log("dry-run: would create the network")
        return None
    if vcn is None:
        vcn = network.create_vcn(oci.core.models.CreateVcnDetails(
            compartment_id=compartment, display_name=VCN_NAME,
            cidr_blocks=["10.0.0.0/16"], dns_label="financehome",
        )).data
        oci.wait_until(network, network.get_vcn(vcn.id), "lifecycle_state", "AVAILABLE")
        log("created network")

    gateways = network.list_internet_gateways(compartment, vcn_id=vcn.id).data
    gateway = first(gateways)
    if gateway is None:
        gateway = network.create_internet_gateway(oci.core.models.CreateInternetGatewayDetails(
            compartment_id=compartment, vcn_id=vcn.id, is_enabled=True,
            display_name="finance-home-igw",
        )).data
    network.update_route_table(vcn.default_route_table_id, oci.core.models.UpdateRouteTableDetails(
        route_rules=[oci.core.models.RouteRule(
            destination="0.0.0.0/0", destination_type="CIDR_BLOCK", network_entity_id=gateway.id,
        )],
    ))

    rules = [oci.core.models.IngressSecurityRule(
        protocol="6", source="0.0.0.0/0",
        tcp_options=oci.core.models.TcpOptions(destination_port_range=oci.core.models.PortRange(min=port, max=port)),
    ) for port in OPEN_TCP_PORTS]
    # Keep Oracle's default ICMP rule so path-MTU discovery still works.
    rules.append(oci.core.models.IngressSecurityRule(
        protocol="1", source="0.0.0.0/0", icmp_options=oci.core.models.IcmpOptions(type=3, code=4),
    ))
    network.update_security_list(vcn.default_security_list_id, oci.core.models.UpdateSecurityListDetails(
        ingress_security_rules=rules,
        egress_security_rules=[oci.core.models.EgressSecurityRule(protocol="all", destination="0.0.0.0/0")],
    ))

    subnets = network.list_subnets(compartment, vcn_id=vcn.id, lifecycle_state="AVAILABLE").data
    subnet = first(subnets)
    if subnet is None:
        subnet = network.create_subnet(oci.core.models.CreateSubnetDetails(
            compartment_id=compartment, vcn_id=vcn.id, cidr_block="10.0.0.0/24",
            display_name="finance-home-public", dns_label="public",
            prohibit_public_ip_on_vnic=False,
        )).data
        oci.wait_until(network, network.get_subnet(subnet.id), "lifecycle_state", "AVAILABLE")
    return subnet.id


def ubuntu_image(compute, compartment: str, shape: str) -> str:
    images = compute.list_images(
        compartment, operating_system="Canonical Ubuntu", operating_system_version="24.04",
        shape=shape, sort_by="TIMECREATED", sort_order="DESC",
    ).data
    image = first(images, lambda item: "Minimal" not in item.display_name)
    if image is None:
        raise RuntimeError(f"no Ubuntu 24.04 image for {shape}")
    return image.id


def existing_instance(compute, compartment: str):
    for item in compute.list_instances(compartment, display_name=NAME).data:
        if item.lifecycle_state not in {"TERMINATED", "TERMINATING"}:
            return item
    return None


def public_ip(compute, network, compartment: str, instance_id: str) -> str | None:
    for attachment in compute.list_vnic_attachments(compartment, instance_id=instance_id).data:
        vnic = network.get_vnic(attachment.vnic_id).data
        if vnic.public_ip:
            return vnic.public_ip
    return None


TASK_NAME = "FinanceHome Oracle Grab"


def stop_schedule() -> None:
    """Turn off the Windows scheduled task once the VM exists."""
    if sys.platform == "win32":
        import subprocess

        subprocess.run(["schtasks", "/Change", "/TN", TASK_NAME, "/DISABLE"], capture_output=True, check=False)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if RESULT_FILE.exists() and not args.dry_run:
        return 0  # already have the VM; the scheduled task does nothing

    config = oci.config.from_file()
    oci.config.validate_config(config)
    compartment = config["tenancy"]
    identity = oci.identity.IdentityClient(config)
    compute = oci.core.ComputeClient(config)
    network = oci.core.VirtualNetworkClient(config)

    found = existing_instance(compute, compartment)
    if found is not None:
        if found.lifecycle_state == "RUNNING":
            ip = public_ip(compute, network, compartment, found.id)
            RESULT_FILE.write_text(json.dumps({"instance_id": found.id, "shape": found.shape, "public_ip": ip}, indent=2))
            log(f"VM ready: {found.shape} at {ip}")
            stop_schedule()
        else:
            log(f"VM exists, state {found.lifecycle_state}; waiting")
        return 0

    domain = identity.list_availability_domains(compartment).data[0].name
    subnet_id = ensure_network(network, compartment, args.dry_run)
    ssh_key = SSH_PUBLIC_KEY.read_text(encoding="utf-8").strip()

    # Oracle answers 429 when a second launch follows within the same minute,
    # so each scheduled run asks for one shape, taking turns between runs.
    turn = int(time.time() // 180) % len(SHAPES)
    for option in (SHAPES if args.dry_run else [SHAPES[turn]]):
        shape = option["shape"]
        image_id = ubuntu_image(compute, compartment, shape)
        if args.dry_run:
            log(f"dry-run ok: {shape} image {image_id[-12:]} in {domain}")
            continue
        details = oci.core.models.LaunchInstanceDetails(
            compartment_id=compartment, availability_domain=domain, display_name=NAME, shape=shape,
            source_details=oci.core.models.InstanceSourceViaImageDetails(image_id=image_id),
            create_vnic_details=oci.core.models.CreateVnicDetails(subnet_id=subnet_id, assign_public_ip=True),
            metadata={"ssh_authorized_keys": ssh_key},
        )
        if "ocpus" in option:
            details.shape_config = oci.core.models.LaunchInstanceShapeConfigDetails(
                ocpus=option["ocpus"], memory_in_gbs=option["memory_gb"],
            )
        try:
            instance = compute.launch_instance(details).data
        except oci.exceptions.ServiceError as exc:
            if exc.status in (500, 429) or "capacity" in str(exc.message).lower():
                log(f"{shape}: {exc.code} ({exc.status}) - no free capacity yet")
                continue
            raise
        log(f"{shape}: launched, waiting for it to start")
        oci.wait_until(compute, compute.get_instance(instance.id), "lifecycle_state", "RUNNING", max_wait_seconds=900)
        ip = public_ip(compute, network, compartment, instance.id)
        RESULT_FILE.write_text(json.dumps({"instance_id": instance.id, "shape": shape, "public_ip": ip}, indent=2))
        log(f"VM ready: {shape} at {ip}")
        stop_schedule()
        return 0
    return 0 if args.dry_run else 2


if __name__ == "__main__":
    sys.exit(main())
