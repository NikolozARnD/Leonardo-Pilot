import { useSyncExternalStore } from 'react';
import type { LayerId } from "../state/editorSlice";

type Listener = () => void;

function create<T>(
  initializer: (
    set: (partial: Partial<T> | ((state: T) => Partial<T>), replace?: boolean) => void,
    get: () => T,
  ) => T,
) {
  let state: T;
  const listeners = new Set<Listener>();

  const getState = () => state;
  const setState = (
    partial: Partial<T> | ((state: T) => Partial<T>),
    replace = false,
  ) => {
    const nextState = typeof partial === 'function'
      ? (partial as (state: T) => Partial<T>)(state)
      : partial;
    state = replace ? (nextState as T) : { ...state, ...nextState };
    listeners.forEach((listener) => listener());
  };

  state = initializer(setState, getState);

  const subscribe = (listener: Listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const useStore = <U>(selector: (state: T) => U): U =>
    useSyncExternalStore(subscribe, () => selector(state), () => selector(state));

  (useStore as any).getState = getState;
  (useStore as any).setState = setState;

  return useStore as unknown as {
    <U>(selector: (state: T) => U): U;
    getState: () => T;
    setState: typeof setState;
  };
}

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
};

interface State {
  devices: any[];
  addDevice: (device: any) => void;
  messages: ChatMessage[];
  addMessage: (msg: ChatMessage) => void;
  clearMessages: () => void;
  isLeftPanelCollapsed: boolean;
  isRightPanelCollapsed: boolean;
  isAIPanelCollapsed: boolean;
  setLeftPanelCollapsed: (collapsed: boolean) => void;
  setRightPanelCollapsed: (collapsed: boolean) => void;
  setAIPanelCollapsed: (collapsed: boolean) => void;
  activeLayer: LayerId;
  setActiveLayer: (layer: LayerId) => void;
}

export const useStore = create<State>((set) => ({
  devices: [],
  addDevice: (device) => set((state) => ({ devices: [...state.devices, device] })),
  messages: [],
  addMessage: (msg) => set((state) => ({ messages: [...state.messages, msg] })),
  clearMessages: () => set(() => ({ messages: [] })),
  isLeftPanelCollapsed: false,
  isRightPanelCollapsed: false,
  isAIPanelCollapsed: false,
  setLeftPanelCollapsed: (collapsed) => set(() => ({ isLeftPanelCollapsed: collapsed })),
  setRightPanelCollapsed: (collapsed) => set(() => ({ isRightPanelCollapsed: collapsed })),
  setAIPanelCollapsed: (collapsed) => set(() => ({ isAIPanelCollapsed: collapsed })),
  activeLayer: "video",
  setActiveLayer: (layer) => set(() => ({ activeLayer: layer })),
}));
