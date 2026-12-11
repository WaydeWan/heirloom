import "server-only";
import { serverConfig } from "./env";
import { rpc } from "./rpc";

// Digital Asset Standard (DAS) API, offered by Helius and other RPC providers.
// Used only to find compressed NFTs and Metaplex Core assets, which are not SPL token accounts.

export interface DasAsset {
  id: string;
  interface: string;
  content?: { metadata?: { name?: string; symbol?: string; description?: string }; links?: { image?: string } };
  grouping?: Array<{ group_key: string; group_value: string; verified?: boolean; collection_metadata?: { name?: string } }>;
  compression?: { compressed: boolean };
  ownership?: { owner: string };
  burnt?: boolean;
}

export function dasAvailable(): boolean {
  return serverConfig().rpcLabel === "helius";
}

export async function getAssetsByOwner(owner: string, maxPages = 5): Promise<{ items: DasAsset[]; complete: boolean }> {
  const items: DasAsset[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await rpc<{ total: number; items: DasAsset[] }>("getAssetsByOwner", {
      ownerAddress: owner,
      page,
      limit: 1000,
      displayOptions: { showFungible: false, showCollectionMetadata: true, showUnverifiedCollections: true },
    });
    items.push(...res.items);
    if (res.items.length < 1000) return { items, complete: true };
  }
  return { items, complete: false };
}
