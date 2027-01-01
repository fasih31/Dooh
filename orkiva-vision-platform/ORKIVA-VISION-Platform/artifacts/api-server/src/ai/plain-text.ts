/** Arabic-Indic and Persian digits as 0 to 9, and the Arabic percent, decimal and thousands signs as the Latin ones. */
export function latinDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066A/g, "%").replace(/\u066B/g, ".").replace(/\u066C/g, ",");
}

/**
 * Lower case with Latin digits, and Arabic without its short vowels or letter
 * variants (أ إ آ are ا, ة is ه, ى is ي), so a phrase is read however it was typed.
 */
export function plainText(text: string): string {
  return latinDigits(text).toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[’‘]/g, "'").replace(/[–—]/g, "-").replace(/،/g, ",");
}
