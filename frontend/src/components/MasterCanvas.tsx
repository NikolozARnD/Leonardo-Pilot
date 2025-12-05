import React from "react";
import type { MultiCanvasState } from "../lib/editor";
import type { RackLayoutState } from "../lib/racks";

type Props = {
  graphs: MultiCanvasState;
  rackLayout: RackLayoutState;
};

const MasterCanvas: React.FC<Props> = ({ graphs, rackLayout }) => {
  return (
    <div className="flex h-full w-full items-center justify-center bg-slate-900 text-slate-100">
      <div className="text-center">
        <div className="text-xl font-semibold mb-2">Master Canvas</div>
        <div className="text-sm opacity-70">
          Placeholder view. Racks and device inventory UI will be implemented in the next steps.
        </div>
      </div>
    </div>
  );
};

export default MasterCanvas;
