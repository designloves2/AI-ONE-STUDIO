// studioScreens.ts — screens with their own Asset view (MiniMax H3, LTX 2.5) hand it to the desktop menu row.
export interface AssetScreen { isOpen: () => boolean; set: (on: boolean) => void }
const screens: Record<string, AssetScreen> = {};
export function registerAssetScreen(key: string, screen: AssetScreen) { screens[key] = screen; }
export const assetScreen = (key: string): AssetScreen | undefined => screens[key];
/** A screen's Asset view opened or closed: the menu row repaints. */
export const assetViewChanged = () => window.dispatchEvent(new CustomEvent("aos-asset-view"));
