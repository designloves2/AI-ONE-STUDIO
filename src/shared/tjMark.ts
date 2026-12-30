// tjMark.ts — the mark on requests that may use this PC's GPU (node v1.102.0): the ComfyUI server lets a local Basalt LLM leave the
// VRAM for marked requests only. Every local POST /prompt and every LLM route call carries it; new ones must use both helpers.
// Same address (proxy): a header. ComfyUI on another address: ?tj_node=1, because its CORS answer does not allow a new header.
import { getComfyBase } from "./comfyBase";

export const tjPath = (path: string): string => (getComfyBase() ? `${path}${path.includes("?") ? "&" : "?"}tj_node=1` : path);
export const tjHeaders = (): Record<string, string> => ({ "Content-Type": "application/json", ...(getComfyBase() ? {} : { "X-TJ-Node": "1" }) });
