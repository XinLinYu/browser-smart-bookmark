import type { TopBarInitialView } from '../domain/types';

export interface TopBarUiMountOptions {
  readonly initialView: TopBarInitialView;
  readonly autoFocusSearch: boolean;
  readonly onUnmounted: () => void;
}

export interface TopBarUiBridge {
  readonly mount: (options: TopBarUiMountOptions) => Promise<void>;
  readonly requestGracefulClose: () => void;
  readonly unmountImmediately: () => void;
  readonly isMounted: () => boolean;
}

declare global {
  var __bsbTopBarUiBridge: TopBarUiBridge | undefined;
}
