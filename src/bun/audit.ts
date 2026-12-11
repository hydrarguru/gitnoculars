import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { WriteOperation } from "./commands";

export interface AuditEntry {
	at: string;
	repo: string;
	operation: WriteOperation;
	args: string[];
	ok: boolean;
}

export class AuditLog {
	constructor(private readonly filePath: string) {}

	async record(entry: AuditEntry): Promise<void> {
		try {
			const line = `${JSON.stringify(entry)}\n`;
			await mkdir(dirname(this.filePath), { recursive: true });
			await appendFile(this.filePath, line, "utf8");
		} catch {
			// An audit failure must never fail the git operation it describes.
		}
	}
}
