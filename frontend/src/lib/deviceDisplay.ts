export function getDeviceUiName(device: any): string {
  const c = typeof device?.customName === "string" ? device.customName.trim() : "";
  if (c) return c;
  const n = typeof device?.name === "string" ? device.name.trim() : "";
  if (n) return n;
  const nb = typeof device?.netbox?.name === "string" ? device.netbox.name.trim() : "";
  if (nb) return nb;
  return "Device";
}
