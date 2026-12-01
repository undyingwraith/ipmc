import { Channel, invoke } from '@tauri-apps/api/core';
import { IConfigurationService, IIpfsService, INodeService } from 'ipmc-interfaces';
import { IpmcApp } from "ipmc-ui";

const configService: IConfigurationService = {
	getProfile: (id) => invoke('get_profile', { id }),
	getProfiles: () => invoke('get_profiles'),
	removeProfile: (id) => invoke('remove_profile', { id }),
	setProfile: (id, profile) => invoke('set_profile', { id, profile })
};

const nodeService: INodeService = {
	create: async (profile) => {
		await invoke('create_node', { profile });

		const id = profile.id;
		const node_id: string = await invoke('ipfs_id', { id });
		let handlers = new Map<Symbol, (peers: { peer: string, addrs: string[]; }[]) => void>();
		let peers: { peer: string, addrs: string[]; }[] = [];

		type ConnectionEvent = {
			event: 'connected';
			data: { peer: string, addrs: string[]; };
		} | {
			event: 'disconnected';
			data: string;
		};

		const onEvent = new Channel<ConnectionEvent>();
		onEvent.onmessage = (message) => {
			if (message.event == 'connected') {
				peers.push(message.data);
			} else {
				peers = peers.filter(p => p.peer != message.data);
			}
			for (let h of handlers) {
				h[1](peers);
			}
		};

		// Do not await it keeps running until the node gets stopped
		invoke('ipfs_events', {
			id,
			onEvent,
		});
		const api: IIpfsService = {
			addPin: (cid) => invoke('ipfs_add_pin', { cid, id }),
			fetch: async (cid, path) => (await invoke('ipfs_fetch', { cid, id, path: path ?? '/' })) as Uint8Array<ArrayBuffer>,
			id: () => node_id,
			isPinned: (cid) => invoke('ipfs_is_pinned', { cid, id }),
			ls: (cid, _) => invoke('ipfs_ls', { cid, id }),
			resolve: (ipns) => invoke('ipfs_resolve', { ipns, id }),
			rmPin: (cid) => invoke('ipfs_rm_pin', { cid, id }),
			stop: () => invoke('ipfs_stop', { id }),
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
		return api;
	}
};

function App() {
	return (
		<IpmcApp
			configService={configService}
			nodeService={nodeService}
		/>
	);
}

export default App;
