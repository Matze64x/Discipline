/**
 * Common units and how they relate, to suggest how amounts convert when a habit's unit changes
 * (e.g. min → h: ÷ 60). Anything not listed (steps, pages, cups, …) isn't converted unless the user
 * says by what.
 */
import type { Conversion } from '../core';

/** Each group's units with their size in the group's smallest one */
const GROUPS: readonly (readonly [readonly string[], number])[][] = [
	[
		[['s', 'sec', 'secs', 'second', 'seconds'], 1],
		[['min', 'mins', 'minute', 'minutes'], 60],
		[['h', 'hr', 'hrs', 'hour', 'hours'], 3600],
	],
	[
		[['m', 'meter', 'meters', 'metre', 'metres'], 1],
		[['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'], 1000],
	],
	[
		[['g', 'gram', 'grams'], 1],
		[['kg', 'kilogram', 'kilograms'], 1000],
	],
	[
		[['ml'], 1],
		[['cl'], 10],
		[['l', 'liter', 'liters', 'litre', 'litres'], 1000],
	],
];

function find(unit: string): { group: number; size: number } | null {
	const name = unit.trim().toLowerCase();
	for (const [group, units] of GROUPS.entries()) {
		for (const [names, size] of units) if (names.includes(name)) return { group, size };
	}
	return null;
}

/** How amounts in `from` become amounts in `to` (null: unknown, or no change) */
export function conversionBetween(from: string, to: string): Conversion | null {
	const [a, b] = [find(from), find(to)];
	if (!a || !b || a.group !== b.group || a.size === b.size) return null;
	return a.size > b.size ? { op: '×', by: a.size / b.size } : { op: '÷', by: b.size / a.size };
}
