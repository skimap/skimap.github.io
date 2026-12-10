// Components never contain raw colours: no hex, no functional rgb notation, no Tailwind palette colour classes.
// Data colours live in legend.ts and map/style.ts and reach components as inline styles.
const HEX = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z])';
const RGB = '\\brgba?\\(';
const PALETTE = '(?<![\\w-])(?:[a-z-]+:)*(?:(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|accent|caret|shadow|placeholder)-(?:gray|blue|red|green|amber|slate)-\\d{2,3}|(?:text|bg)-(?:white|black))(?![\\w-])';
const RAW = new RegExp(`${HEX}|${RGB}|${PALETTE}`, 'g');

/** Every raw colour found in a source text. */
export function findRawColours(source: string): string[] {
    return source.match(RAW) ?? [];
}
