interface RemoteParts {
	authority: string;
	hostname: string;
	path: string;
}

function parseRemote(remote: string): RemoteParts | null {
	const value = remote.trim();
	if (value.length === 0) return null;

	let authority: string;
	let hostname: string;
	let path: string;

	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
		let url: URL;
		try {
			url = new URL(value);
		} catch {
			return null;
		}
		if (url.hostname.length === 0) return null;
		const keepPort = url.protocol === "http:" || url.protocol === "https:";
		authority = keepPort ? url.host : url.hostname;
		hostname = url.hostname;
		path = url.pathname;
	} else {
		if (/^[a-z]:[\\/]/i.test(value)) return null;
		const match = /^(?:[^@/\\]+@)?([^:/\\]+):(.+)$/.exec(value);
		if (match === null || match[1] === undefined || match[2] === undefined) return null;
		if (match[2].includes("\\")) return null;
		authority = match[1];
		hostname = match[1];
		path = match[2];
	}

	path = path
		.replace(/^\/+/, "")
		.replace(/\/+$/, "")
		.replace(/\.git$/i, "")
		.replace(/\/+$/, "");
	if (authority.length === 0 || path.length === 0) return null;

	return { authority, hostname: hostname.toLowerCase(), path };
}

export function remoteWebUrl(remote: string | null): string | null {
	if (remote === null) return null;
	const parts = parseRemote(remote);
	if (parts === null) return null;
	return `https://${parts.authority}/${parts.path}`;
}

function commitPath(hostname: string, repositoryPath: string, hash: string): string {
	if (hostname === "gitlab.com" || hostname.includes("gitlab")) {
		return `${repositoryPath}/-/commit/${hash}`;
	}
	if (hostname === "bitbucket.org" || hostname.endsWith(".bitbucket.org")) {
		return `${repositoryPath}/commits/${hash}`;
	}
	return `${repositoryPath}/commit/${hash}`;
}

export function commitWebUrl(remote: string | null, hash: string): string | null {
	if (remote === null) return null;
	const parts = parseRemote(remote);
	if (parts === null) return null;
	return `https://${parts.authority}/${commitPath(parts.hostname, parts.path, hash)}`;
}
