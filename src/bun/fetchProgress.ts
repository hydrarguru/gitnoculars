const PHASE_LINE =
	/^(Enumerating objects|Counting objects|Compressing objects|Receiving objects|Resolving deltas|Updating references|Updating files):\s*(.*)$/;
const PERCENT = /^(\d{1,3})%/;
const DONE = /done\.?$/i;

export interface ProgressLine {
	phase: string;
	percent: number | null;
}

export function parseProgressLine(line: string): ProgressLine | null {
	const text = line.replace(/\r+$/, "").trim();
	if (text.length === 0) return null;
	if (/^remote:/i.test(text) || /^From\s/i.test(text)) return null;

	const match = PHASE_LINE.exec(text);
	if (!match) return null;

	const phase = match[1] as string;
	const rest = match[2] ?? "";
	const percent = PERCENT.exec(rest);
	if (percent) return { phase, percent: Math.min(100, Number(percent[1])) };
	if (DONE.test(rest)) return { phase, percent: null };
	return null;
}
