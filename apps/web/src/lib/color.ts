// Given a background like "#1a2b3c", return black or white text so it stays readable.
// Uses the standard "relative luminance" idea: bright background => dark text.
export function readableTextColor(hex: string): "#000000" | "#ffffff" {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!match?.[1]) return "#000000";

    const value = parseInt(match[1], 16);
    const r = (value >> 16) & 255;
    const g = (value >> 8) & 255;
    const b = value & 255;

    // Weighted brightness: our eyes are most sensitive to green, least to blue.
    const brightness = (r * 299 + g * 587 + b * 114) / 1000;
    return brightness > 150 ? "#000000" : "#ffffff";
}
