import { CliError } from "../cli-error.ts";

// Linux Secret Service statuses from native-secret-linux.c. An unavailable
// store is an environment problem the user can fix, not a CLI bug.
const UNAVAILABLE = new Map([
  [
    -3,
    "The system credential store is unavailable because libsecret is not installed. Install libsecret, or supply INTH_TOKEN for headless use.",
  ],
  [
    -4,
    "The system credential store is unavailable because the session bus cannot be reached. Run inth in a desktop session, or supply INTH_TOKEN for headless use.",
  ],
  [
    -5,
    "The system credential store is unavailable because no Secret Service is running. Start a keyring such as GNOME Keyring or KWallet, or supply INTH_TOKEN for headless use.",
  ],
]);
export const credentialError = (operation: string, status: number): Error => {
  if (process.platform === "darwin" && status === -128) {
    return new CliError(
      "cancelled",
      "Keychain access cancelled. Run the command again to allow access."
    );
  }
  // macOS passes OSStatus through, where -4 is errSecUnimplemented.
  const unavailable =
    process.platform === "linux" ? UNAVAILABLE.get(status) : undefined;
  return unavailable
    ? new CliError("credential_store_unavailable", unavailable)
    : new Error(`System credential store ${operation} failed (${status}).`);
};
