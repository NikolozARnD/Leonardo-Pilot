export type LayerId =
  | "video"
  | "audio"
  | "fiber"
  | "power"
  | "sync"
  | "network"
  | "ip"
  | "control"
  | "monitoring";

export interface UiState {
  activeLayer: LayerId;
  rightSidebarTab: "properties" | "control" | "crosspoints" | "sotdb" | "river";
  aiExpanded: boolean;
  showModelOutput: boolean;
  hideVertexLines: boolean;
  hideVertexStems: boolean;
  isLeftPanelCollapsed: boolean;
  isRightPanelCollapsed: boolean;
  netboxActivated: boolean;
}

export const LAYER_META: { id: LayerId; label: string; key: string }[] = [
  { id: "video", label: "Video", key: "1" },
  { id: "audio", label: "Audio", key: "2" },
  { id: "network", label: "Network", key: "3" },
  { id: "ip", label: "KVM/IP", key: "4" },
  { id: "fiber", label: "Fiber", key: "5" },
  { id: "power", label: "Power", key: "6" },
  { id: "control", label: "Control", key: "7" },
  { id: "monitoring", label: "Monitoring", key: "8" },
  { id: "sync", label: "Sync", key: "9" },
];

export const defaultUiState: UiState = {
  activeLayer: "video",
  rightSidebarTab: "properties",
  aiExpanded: true,
  showModelOutput: false,
  hideVertexLines: false,
  hideVertexStems: false,
  isLeftPanelCollapsed: false,
  isRightPanelCollapsed: false,
  netboxActivated: false,
};
