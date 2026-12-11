export const READ_TIMEOUT_MS = 15_000;
export const FETCH_TIMEOUT_MS = 60_000;
export const MAX_DIFF_BYTES = 2 * 1024 * 1024;
const MAX_STDERR_BYTES = 64 * 1024;

export interface GitRunOptions {
	cwd: string;
	timeoutMs: number;
	readOnly: boolean;
	maxStdout?: number;
}

export interface GitRunOutput {
	stdout: string;
	stderr: string;
	exitCode: number;
	timedOut: boolean;
	truncated: boolean;
}

export interface GitRunner {
	path: string;
	run(args: string[], options: GitRunOptions): Promise<GitRunOutput>;
	runStreaming(
		args: string[],
		options: GitRunOptions,
		onStderrLine: (line: string) => void,
	): Promise<GitRunOutput>;
}

interface CapturedStream {
	text: string;
	truncated: boolean;
}

const DECODER = new TextDecoder("utf-8");

async function collect(
	reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
	maxBytes: number,
	onLimit: () => void,
	onLine?: (line: string) => void,
): Promise<CapturedStream> {
	if (!reader) return { text: "", truncated: false };

	const chunks: Uint8Array[] = [];
	const decoder = onLine ? new TextDecoder("utf-8") : null;
	let carry = "";
	let total = 0;
	let truncated = false;

	const feed = (value: Uint8Array) => {
		if (!decoder || !onLine) return;
		carry += decoder.decode(value, { stream: true });
		const lines = carry.split(/\r\n|\r|\n/);
		carry = lines.pop() ?? "";
		for (const line of lines) {
			if (line.length > 0) onLine(line);
		}
	};

	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			const remaining = maxBytes - total;
			if (value.byteLength > remaining) {
				if (remaining > 0) {
					const kept = value.subarray(0, remaining);
					chunks.push(kept);
					total += remaining;
					feed(kept);
				}
				truncated = true;
				onLimit();
				break;
			}
			chunks.push(value);
			total += value.byteLength;
			feed(value);
		}
	} catch {
		// The child was stopped while we were reading; keep what arrived.
	} finally {
		await reader.cancel().catch(() => {});
	}

	if (decoder && onLine) {
		carry += decoder.decode();
		if (carry.length > 0) onLine(carry);
	}

	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: DECODER.decode(bytes), truncated };
}

async function runProcess(
	gitPath: string,
	args: string[],
	options: GitRunOptions,
	onStderrLine?: (line: string) => void,
): Promise<GitRunOutput> {
	const proc = Bun.spawn([gitPath, "-c", "core.quotepath=off", ...args], {
		cwd: options.cwd,
		env: {
			...process.env,
			GIT_TERMINAL_PROMPT: "0",
			GIT_OPTIONAL_LOCKS: options.readOnly ? "0" : "1",
			GIT_PAGER: "cat",
			LC_ALL: "C",
		},
		stdout: "pipe",
		stderr: "pipe",
	});

	const stdoutReader = proc.stdout?.getReader();
	const stderrReader = proc.stderr?.getReader();

	let timedOut = false;
	const stop = () => {
		if (!proc.killed) proc.kill();
	};
	const timer = setTimeout(() => {
		timedOut = true;
		stop();
		void stdoutReader?.cancel().catch(() => {});
		void stderrReader?.cancel().catch(() => {});
	}, options.timeoutMs);

	const [stdout, stderr] = await Promise.all([
		collect(stdoutReader, options.maxStdout ?? 8 * 1024 * 1024, stop),
		collect(stderrReader, MAX_STDERR_BYTES, () => {}, onStderrLine),
	]);

	const exitCode = await proc.exited;
	clearTimeout(timer);

	return {
		stdout: stdout.text,
		stderr: stderr.text,
		exitCode,
		timedOut,
		truncated: stdout.truncated,
	};
}

export function createGitRunner(gitPath: string): GitRunner {
	const run = (args: string[], options: GitRunOptions) => runProcess(gitPath, args, options);
	return {
		path: gitPath,
		run,
		runStreaming: (args, options, onStderrLine) => runProcess(gitPath, args, options, onStderrLine),
	};
}

export async function findGit(): Promise<{ path: string; version: string } | null> {
	const path = Bun.which("git");
	if (!path) return null;

	const result = await createGitRunner(path).run(["--version"], {
		cwd: process.cwd(),
		timeoutMs: 5_000,
		readOnly: true,
	});
	if (result.exitCode !== 0 || result.timedOut) return null;

	const version = firstLine(result.stdout);
	return version.length > 0 ? { path, version } : null;
}

export function firstLine(text: string): string {
	const line = text.trim().split(/\r?\n/, 1)[0] ?? "";
	return line.slice(0, 300);
}
