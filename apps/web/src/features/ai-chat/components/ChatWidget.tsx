'use client';

import React, { useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { ChatPanel } from './ChatPanel';

export function ChatWidget() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Chat Panel */}
      {open && (
        <div className="fixed bottom-20 right-4 z-50 w-[380px] h-[520px] shadow-2xl rounded-2xl overflow-hidden border border-gray-200 bg-white">
          <ChatPanel onClose={() => setOpen(false)} />
        </div>
      )}

      {/* Float Button + Tooltip */}
      <div className="fixed bottom-4 right-4 z-50 group">
        <button
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Đóng trợ lý AI' : 'Mở trợ lý AI'}
          className={`w-14 h-14 rounded-full shadow-lg flex items-center justify-center transition-all duration-300 ${
            open
              ? 'bg-gray-700 hover:bg-gray-800 rotate-0'
              : 'bg-gradient-to-br from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 hover:scale-110'
          }`}
        >
          {open ? (
            <X size={22} className="text-white" />
          ) : (
            <MessageCircle size={22} className="text-white" />
          )}
        </button>

        {/* Tooltip when closed */}
        {!open && (
          <div className="absolute bottom-[68px] right-0 bg-gray-800 text-white text-xs px-3 py-1.5 rounded-lg shadow-md pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
            💬 Hỏi AI tư vấn vật tư
          </div>
        )}
      </div>
    </>
  );
}
