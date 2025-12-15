import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiChevronDown } from "react-icons/fi";

export interface SearchableOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  label?: string;
  value: string | null;
  onChange: (value: string | null) => void;
  options: SearchableOption[];
  placeholder?: string;
  disabled?: boolean;
  onOpen?: () => void;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  label,
  value,
  onChange,
  options,
  placeholder = "Search…",
  disabled,
  onOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleClick(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    if (!query.trim()) return options;
    const q = query.toLowerCase();
    return options.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    setHighlighted(0);
  }, [query, open, filtered.length]);

  const selectHighlighted = () => {
    const opt = filtered[highlighted];
    if (!opt) return;
    onChange(opt.value);
    setOpen(false);
  };

  return (
    <div className="flex flex-col gap-1 text-xs" ref={containerRef}>
      {label && (
        <div className="font-medium text-slate-300 uppercase tracking-wide">{label}</div>
      )}
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setOpen((v) => {
              const next = !v;
              if (!v && next) onOpen?.();
              return next;
            });
          }}
          className="flex w-full items-center justify-between rounded border border-slate-700 bg-slate-900 px-2 py-1 text-left text-[11px] text-slate-100 hover:border-slate-500 disabled:opacity-60"
        >
          <span className="truncate">
            {selectedOption ? selectedOption.label : "Select…"}
          </span>
          <FiChevronDown size={14} className="ml-2 opacity-70" />
        </button>

        {open && !disabled && (
          <div className="absolute z-30 mt-1 w-full rounded border border-slate-700 bg-slate-900 shadow-lg">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                  return;
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlighted((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlighted((h) => Math.max(h - 1, 0));
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  selectHighlighted();
                }
              }}
              className="w-full border-b border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100 outline-none"
              placeholder={placeholder}
            />
            <div className="max-h-52 overflow-y-auto text-[11px]">
              {filtered.length === 0 ? (
                <div className="px-2 py-1 text-slate-500">No results</div>
              ) : (
                filtered.map((opt, idx) => (
                  <button
                    key={opt.value}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    onMouseEnter={() => setHighlighted(idx)}
                    className={`flex w-full items-center px-2 py-1 text-left hover:bg-slate-800 ${
                      highlighted === idx ? "bg-slate-800" : ""
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
