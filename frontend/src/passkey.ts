// Logging in with Face ID (a "passkey"). The face never leaves the device: it unlocks
// a private key on the phone, which signs a one-time question from the server.
import { api } from "./api";

type Descriptor = { id: string; type: "public-key" };
type LoginOptions = { challenge: string; rpId: string; timeout?: number; userVerification?: UserVerificationRequirement; allowCredentials?: Descriptor[] };
type RegistrationOptions = {
  challenge: string;
  rp: PublicKeyCredentialRpEntity;
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout?: number;
  excludeCredentials?: Descriptor[];
  authenticatorSelection?: AuthenticatorSelectionCriteria;
  attestation?: AttestationConveyancePreference;
};

export type PasskeyDevice = { id: number; name: string; created_at: string; last_used_at: string | null };
export type PasskeyList = { supported: boolean; items: PasskeyDevice[] };
export type PasskeyQuestion = { options: LoginOptions; askedAt: number };

const DEVICE_KEY = "finance:passkey-device";
// The server accepts an answer for 5 minutes; ask again a little earlier.
const QUESTION_LIFETIME = 4 * 60_000;

// Which passkey this device used last. It only decides what is shown first and which
// row in the settings is "this device"; the server never relies on it.
export const passkeyHere = () => Number(localStorage.getItem(DEVICE_KEY)) || null;
export const usedPasskeyHere = () => passkeyHere() !== null;
export const rememberPasskeyHere = (id: number) => localStorage.setItem(DEVICE_KEY, String(id));
export const forgetPasskeyHere = () => localStorage.removeItem(DEVICE_KEY);

export const passkeysSupported = () =>
  typeof window.PublicKeyCredential === "function" && typeof navigator.credentials?.get === "function";

/** Face ID, Touch ID, a fingerprint reader or Windows Hello is set up on this device. */
export async function deviceCanRegister() {
  if (!passkeysSupported()) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function toBytes(value: string): Uint8Array<ArrayBuffer> {
  const text = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

export function toText(value: ArrayBuffer) {
  let text = "";
  for (const byte of new Uint8Array(value)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const descriptors = (items: Descriptor[] = []) => items.map((item) => ({ ...item, id: toBytes(item.id) }));

/** Closing the Face ID sheet is a choice, not an error. */
export const wasCancelled = (cause: unknown) =>
  cause instanceof DOMException && (cause.name === "NotAllowedError" || cause.name === "AbortError");

// Nobody can close the sheet this quickly, so it was never shown.
const NEVER_SHOWN = 400;

/** Browsers give the same error for "closed by the user" and "could not open"; only the first may stay silent. */
async function openSheet(open: () => Promise<Credential | null>) {
  const started = performance.now();
  try {
    return await open() as PublicKeyCredential;
  } catch (cause) {
    if (wasCancelled(cause) && performance.now() - started < NEVER_SHOWN) throw new Error("Face ID 沒有打開，請再點一次");
    throw cause;
  }
}

/** null when no device was set up, so the login page shows only the password. */
export async function askPasskeyQuestion(signal?: AbortSignal): Promise<PasskeyQuestion | null> {
  const askedAt = Date.now();
  const result = await api<{ available: boolean; options: LoginOptions | null }>("/auth/passkey/options", { method: "POST", signal });
  return result?.available && result.options ? { options: result.options, askedAt } : null;
}

export const isStale = (question: PasskeyQuestion) => Date.now() - question.askedAt > QUESTION_LIFETIME;

export async function logInWithPasskey({ options }: PasskeyQuestion) {
  const credential = await openSheet(() => navigator.credentials.get({
    publicKey: { ...options, challenge: toBytes(options.challenge), allowCredentials: descriptors(options.allowCredentials) },
  }));
  const response = credential.response as AuthenticatorAssertionResponse;
  const result = await api<{ token: string; passkey_id: number }>("/auth/passkey/login", {
    method: "POST",
    body: JSON.stringify({
      credential: {
        id: credential.id,
        rawId: toText(credential.rawId),
        type: credential.type,
        response: {
          clientDataJSON: toText(response.clientDataJSON),
          authenticatorData: toText(response.authenticatorData),
          signature: toText(response.signature),
        },
      },
    }),
  });
  rememberPasskeyHere(result.passkey_id);
  return result.token;
}

export function deviceName(agent = navigator.userAgent, touchPoints = navigator.maxTouchPoints) {
  if (/iPhone/.test(agent)) return "iPhone";
  // iPads call themselves a Mac, but no Mac has a touch screen.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return "iPad";
  if (/Android/.test(agent)) return "Android";
  if (/Macintosh/.test(agent)) return "Mac";
  if (/Windows/.test(agent)) return "Windows";
  return "";
}

/** Returns false when this device was already set up. */
export async function registerPasskey() {
  const options = await api<RegistrationOptions>("/auth/passkeys/options", { method: "POST" });
  let credential: PublicKeyCredential;
  try {
    credential = await openSheet(() => navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: toBytes(options.challenge),
        user: { ...options.user, id: toBytes(options.user.id) },
        excludeCredentials: descriptors(options.excludeCredentials),
      },
    }));
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "InvalidStateError") return false;
    throw cause;
  }
  const response = credential.response as AuthenticatorAttestationResponse;
  const added = await api<PasskeyDevice>("/auth/passkeys", {
    method: "POST",
    body: JSON.stringify({
      name: deviceName(),
      credential: {
        id: credential.id,
        rawId: toText(credential.rawId),
        type: credential.type,
        response: {
          clientDataJSON: toText(response.clientDataJSON),
          attestationObject: toText(response.attestationObject),
        },
      },
    }),
  });
  rememberPasskeyHere(added.id);
  return true;
}
