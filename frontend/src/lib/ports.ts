export function makePortKey(
  deviceId?: string | null,
  portId?: string | null,
  fallbackName?: string | null
): string | null {
  if (!deviceId) return null;
  const id = portId ?? fallbackName;
  if (!id) return null;
  return `${deviceId}::${id}`;
}
