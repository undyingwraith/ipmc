import { IFileInfo, IIpfsService } from 'ipmc-interfaces';
import { create } from 'kubo-rpc-client';
import { concat } from 'uint8arrays';
import { parseIpns } from './parseIpns';

export async function createRemoteIpfs(url?: string): Promise<IIpfsService> {
	const node = create({ url });
	const id = (await node.id()).id.toString();

	let peers: any[] = [];

	let interval = setInterval(async () => {
		let new_peers = Array.from(Map.groupBy(await node.swarm.peers(), p => p.peer.toString()).entries())
			.map(([p, i]) => ({
				peer: p,
				addrs: i.map(v => v.addr.toString()),
			}));
		if (peers != new_peers) {
			peers = new_peers;
			for (let h of handlers) {
				h[1](peers);
			}
		}
	}, 5000);

	let handlers = new Map<Symbol, (peers: { peer: string, addrs: string[]; }[]) => void>();

	return {
		async ls(cid: string, signal) {
			const files: IFileInfo[] = [];
			for await (const file of node.ls(cid, {
				signal
			})) {
				files.push({
					type: file.type,
					name: file.name,
					cid: file.cid.toString(),
				});
			}
			return files;
		},
		stop() {
			clearInterval(interval);
			return Promise.resolve();
		},
		id() {
			return id;
		},
		async resolve(name) {
			const ipns = parseIpns(name);
			let result = '';
			for await (const res of node.name.resolve('/ipns/' + ipns.name + ipns.path)) {
				result = res;
			}

			return result;
		},
		async isPinned(cid) {
			for await (const res of node.pin.ls({
				paths: cid,
			})) {
				if (res.cid.toString() == cid) {
					return true;
				}
			}
			return false;
		},
		async addPin(cid) {
			await node.pin.add(cid);
		},
		async rmPin(cid) {
			await node.pin.rm(cid);
		},
		async fetch(cid: string, path?: string) {
			const parts = [];
			for await (const buf of node.cat(path ? path.startsWith('/') ? cid + path : cid + '/' + path : cid)) {
				parts.push(buf);
			}
			return concat(parts);
		},
		registerPeerChangeHandler(handler: (peers: { peer: string, addrs: string[]; }[]) => void): Symbol {
			let sym = Symbol();
			handlers.set(sym, handler);
			handler(peers);
			return sym;
		},
		unregisterPeerChangeHandler(sym: Symbol): void {
			if (handlers.has(sym)) {
				handlers.delete(sym);
			}
		},
	};
}
