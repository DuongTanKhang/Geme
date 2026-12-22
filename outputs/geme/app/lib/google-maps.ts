function usableAddress(value: unknown): string {
  const address = typeof value === "string" ? value.trim() : "";
  const normalized = address.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  return !address || /^(dang cap nhat|cap nhat|chua (co|cap nhat)|updating|coming soon)([.\s…]*)$/.test(normalized) ? "" : address;
}

export function googleMapsForAddress(value: unknown) {
  const address = usableAddress(value);
  if (!address) return null;
  const query = encodeURIComponent(address);
  return {
    address,
    directionsUrl: `https://www.google.com/maps/search/?api=1&query=${query}`,
    embedUrl: `https://www.google.com/maps?q=${query}&output=embed`,
  };
}
