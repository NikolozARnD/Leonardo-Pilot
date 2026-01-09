import { getNextExportSessionKey } from "./exportSessionKey";

export function assertExportSessionKeyRemount() {
  const firstKey = getNextExportSessionKey(0);
  const secondKey = getNextExportSessionKey(firstKey);
  if (firstKey === secondKey) {
    throw new Error("Expected exportSessionKey to change for each open (remount check).");
  }
  return true;
}
