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
  rightSidebarTab: "properties" | "control" | "hide" | "river";
  aiExpanded: boolean;
  showModelOutput: boolean;
  hideVertexLines: boolean;
}

export const defaultUiState: UiState = {
  activeLayer: "video",
  rightSidebarTab: "properties",
  aiExpanded: true,
  showModelOutput: false,
  hideVertexLines: false,
};
