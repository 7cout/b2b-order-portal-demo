const NBSP = '\u00A0';

/**
 * Безопасное преобразование копеек из PostgreSQL BIGINT (string) или number
 * в целое число JS (safe integer) без плавающей точки.
 */
export function parseSafeKopecks(val: string | number): number {
  if (typeof val === 'number') {
    if (!Number.isSafeInteger(val)) {
      throw new RangeError(`Некорректное значение копеек (не safe integer): ${String(val)}`);
    }
    return val;
  }

  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new RangeError(`Некорректная строка копеек: "${val}"`);
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed)) {
      throw new RangeError(`Переполнение Number.MAX_SAFE_INTEGER для копеек: "${val}"`);
    }
    return parsed;
  }

  throw new TypeError(`Ожидался string или number для копеек, получен ${typeof val}`);
}

export interface FormatKopecksOptions {
  /** Использовать обычные ASCII-пробелы вместо неразрывных (например, для текстовых логов) */
  asciiSpaces?: boolean;
}

/**
 * Форматирует сумму в целых копейках в бухгалтерский B2B-формат: "131 786,00 ₽".
 * Использует целочисленную арифметику BigInt без деления с плавающей точкой.
 */
export function formatKopecks(kopecks: number, options?: FormatKopecksOptions): string {
  if (!Number.isSafeInteger(kopecks)) {
    throw new RangeError(`Сумма в копейках должна быть целым safe integer, получено: ${String(kopecks)}`);
  }

  const sep = options?.asciiSpaces ? ' ' : NBSP;
  const isNegative = kopecks < 0;
  const abs = BigInt(Math.abs(kopecks));
  const rubles = abs / 100n;
  const kop = abs % 100n;

  const rublesGrouped = rubles
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const kopPadded = kop.toString().padStart(2, '0');
  const sign = isNegative ? '−' : '';

  return `${sign}${rublesGrouped},${kopPadded}${sep}₽`;
}
