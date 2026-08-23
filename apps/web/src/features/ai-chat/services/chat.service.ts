import axiosInstance from '@/lib/axios';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  message: string;
  history?: ChatMessage[];
}

export interface ChatResponse {
  reply: string;
}

export const chatService = {
  send: (data: ChatRequest) =>
    axiosInstance.post<ChatResponse>('/ai-chat', data),
};
