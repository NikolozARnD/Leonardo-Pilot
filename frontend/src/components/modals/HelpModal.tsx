import React, { useState, useEffect } from "react";

type HelpTab = "user" | "developer";

type Props = {
  open: boolean;
  onClose: () => void;
};

// Import the markdown content as raw text
import userGuideContent from "../../docs/USER_GUIDE.md?raw";
import developerGuideContent from "../../docs/DEVELOPER_GUIDE.md?raw";

function parseMarkdownToHtml(markdown: string): string {
  let html = markdown;

  // Headers
  html = html.replace(/^### (.*$)/gim, '<h3 class="text-lg font-semibold text-slate-100 mt-6 mb-2">$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2 class="text-xl font-bold text-slate-100 mt-8 mb-3 pb-2 border-b border-slate-700">$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1 class="text-2xl font-bold text-white mt-4 mb-4">$1</h1>');

  // Bold and italic
  html = html.replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong class="text-slate-100">$1</strong>');
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');

  // Inline code
  html = html.replace(/`([^`]+)`/g, '<code class="bg-slate-800 px-1.5 py-0.5 rounded text-sky-300 text-sm font-mono">$1</code>');

  // Code blocks (triple backticks)
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const escapedCode = code.replace(/</g, '&lt;').replace(/>/g, '&gt;').trim();
    return `<pre class="bg-slate-900 border border-slate-700 rounded-lg p-4 my-4 overflow-x-auto"><code class="text-sm font-mono text-slate-300">${escapedCode}</code></pre>`;
  });

  // Tables
  html = html.replace(/^\|(.+)\|$/gm, (match, content) => {
    const cells = content.split('|').map((cell: string) => cell.trim());
    const isHeaderSeparator = cells.every((cell: string) => /^[-:]+$/.test(cell));
    if (isHeaderSeparator) return '';

    const cellHtml = cells.map((cell: string, index: number) => {
      const isHeader = match.includes('---') === false && index === 0;
      return `<td class="border border-slate-700 px-3 py-2 text-sm">${cell}</td>`;
    }).join('');
    return `<tr class="hover:bg-slate-800/50">${cellHtml}</tr>`;
  });

  // Wrap tables
  html = html.replace(/((?:<tr[^>]*>.*?<\/tr>\s*)+)/g, '<table class="w-full border-collapse border border-slate-700 my-4"><tbody>$1</tbody></table>');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" class="text-sky-400 hover:text-sky-300 underline" target="_blank" rel="noopener noreferrer">$1</a>');

  // Unordered lists
  html = html.replace(/^- (.*$)/gim, '<li class="ml-4 text-slate-300">$1</li>');
  html = html.replace(/(<li[^>]*>.*<\/li>\n?)+/g, '<ul class="list-disc list-inside my-2 space-y-1">$&</ul>');

  // Ordered lists
  html = html.replace(/^\d+\. (.*$)/gim, '<li class="ml-4 text-slate-300">$1</li>');

  // Blockquotes
  html = html.replace(/^> (.*$)/gim, '<blockquote class="border-l-4 border-sky-500 pl-4 my-4 text-slate-400 italic">$1</blockquote>');

  // Horizontal rules
  html = html.replace(/^---$/gim, '<hr class="border-slate-700 my-8" />');

  // Paragraphs (wrap remaining lines)
  html = html.replace(/^(?!<[a-z]|$)(.+)$/gim, '<p class="text-slate-300 my-2 leading-relaxed">$1</p>');

  // Clean up empty paragraphs
  html = html.replace(/<p[^>]*>\s*<\/p>/g, '');

  return html;
}

export default function HelpModal({ open, onClose }: Props) {
  const [activeTab, setActiveTab] = useState<HelpTab>("user");
  const [searchQuery, setSearchQuery] = useState("");
  const [content, setContent] = useState<string>("");

  useEffect(() => {
    if (open) {
      const rawContent = activeTab === "user" ? userGuideContent : developerGuideContent;
      let filtered = rawContent;

      if (searchQuery.trim()) {
        const lines = rawContent.split('\n');
        const matchingLines: string[] = [];
        let inMatchingSection = false;
        let currentSection: string[] = [];

        for (const line of lines) {
          if (line.startsWith('#')) {
            if (inMatchingSection && currentSection.length > 0) {
              matchingLines.push(...currentSection);
            }
            currentSection = [line];
            inMatchingSection = line.toLowerCase().includes(searchQuery.toLowerCase());
          } else {
            currentSection.push(line);
            if (line.toLowerCase().includes(searchQuery.toLowerCase())) {
              inMatchingSection = true;
            }
          }
        }
        if (inMatchingSection && currentSection.length > 0) {
          matchingLines.push(...currentSection);
        }

        filtered = matchingLines.length > 0 ? matchingLines.join('\n') : rawContent;
      }

      setContent(parseMarkdownToHtml(filtered));
    }
  }, [open, activeTab, searchQuery]);

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background: "rgba(0,0,0,0.75)",
        zIndex: 100,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-950 border border-slate-800 rounded-xl shadow-2xl w-[900px] max-w-[95vw] h-[85vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <svg className="w-6 h-6 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <h2 className="text-lg font-semibold text-white">Leonardo Help</h2>
            </div>

            {/* Tab switcher */}
            <div className="flex bg-slate-900 rounded-lg p-1">
              <button
                onClick={() => setActiveTab("user")}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  activeTab === "user"
                    ? "bg-sky-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                User Guide
              </button>
              <button
                onClick={() => setActiveTab("developer")}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  activeTab === "developer"
                    ? "bg-sky-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Developer Guide
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Search */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search documentation..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-64 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 pl-9 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
              />
              <svg className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            <button
              onClick={onClose}
              className="text-slate-400 hover:text-white transition-colors p-1 hover:bg-slate-800 rounded"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          <div
            className="prose prose-invert max-w-none"
            dangerouslySetInnerHTML={{ __html: content }}
          />
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <div>
            {activeTab === "user" ? "User Guide" : "Developer Guide"} | Leonardo v1.0
          </div>
          <div className="flex items-center gap-4">
            <span>Press <kbd className="bg-slate-800 px-1.5 py-0.5 rounded">Esc</kbd> to close</span>
          </div>
        </div>
      </div>
    </div>
  );
}
