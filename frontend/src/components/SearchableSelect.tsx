import React, { useEffect, useMemo, useRef, useState } from "react";

export type SearchableSelectOption = { label: string; value: number | string };

type Props = {
  options: SearchableSelectOption[];
  value: number | string;
  onChange: (value: number | string) => void;
  placeholder?: string;
  style?: React.CSSProperties;
  className?: string;
};

export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Search & select...",
  style,
  className,
}: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = options.find((o) => String(o.value) === String(value));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, search]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearch("");
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isOpen]);

  return (
    <div ref={containerRef} style={{ position: "relative", ...style }} className={className}>
      <div
        onClick={() => {
          setIsOpen(!isOpen);
          if (!isOpen) setTimeout(() => inputRef.current?.focus(), 0);
        }}
        className="bg-slate-800 border border-slate-700 rounded px-2 py-1 cursor-pointer flex items-center justify-between"
        style={{ minHeight: 34 }}
      >
        <span className="overflow-hidden text-ellipsis whitespace-nowrap flex-1" style={{ color: selectedOption ? "#e2e8f0" : "#64748b" }}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="ml-2 text-slate-500 text-[10px]">{isOpen ? "\u25B2" : "\u25BC"}</span>
      </div>
      {isOpen && (
        <div
          className="absolute top-full left-0 right-0 z-[100] bg-slate-900 border border-slate-700 rounded mt-0.5 flex flex-col"
          style={{ maxHeight: 240, boxShadow: "0 4px 12px rgba(0,0,0,0.4)" }}
        >
          <div className="p-1.5 border-b border-slate-800">
            <input
              ref={inputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Type to search..."
              className="w-full bg-slate-800 border border-slate-700 rounded px-2 py-1 text-sm text-slate-200 outline-none"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsOpen(false);
                  setSearch("");
                } else if (e.key === "Enter" && filtered.length === 1) {
                  onChange(filtered[0].value);
                  setIsOpen(false);
                  setSearch("");
                }
              }}
            />
          </div>
          <div className="overflow-y-auto flex-1">
            <div
              onClick={() => {
                onChange("");
                setIsOpen(false);
                setSearch("");
              }}
              className="px-2.5 py-1.5 cursor-pointer text-slate-500 text-[13px] hover:bg-slate-800"
              style={{ background: !value ? "#1e293b" : undefined }}
            >
              {placeholder}
            </div>
            {filtered.length === 0 ? (
              <div className="px-2.5 py-2 text-slate-600 text-xs text-center">
                No matches
              </div>
            ) : (
              filtered.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <div
                    key={opt.value}
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                      setSearch("");
                    }}
                    className="px-2.5 py-1.5 cursor-pointer text-[13px] hover:bg-slate-800"
                    style={{ color: isSelected ? "#60a5fa" : "#e2e8f0", background: isSelected ? "#1e293b" : undefined }}
                  >
                    {opt.label}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
