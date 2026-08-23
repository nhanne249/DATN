import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';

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

@Injectable()
export class AiChatService {
  private readonly logger = new Logger(AiChatService.name);
  private readonly client: Anthropic | null;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('AI_API_KEY') || '';
    const baseURL = this.config.get<string>('AI_API_URL') || undefined;
    this.model = this.config.get<string>('AI_MODEL') || 'claude-sonnet-4-20250514';

    if (apiKey) {
      this.client = new Anthropic({ apiKey, baseURL });
    } else {
      this.client = null;
    }
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (!this.client) {
      return {
        reply:
          '⚠️ AI chat chưa được cấu hình. Vui lòng liên hệ quản trị viên để thiết lập API key.',
      };
    }

    const systemPrompt = this.getSystemPrompt();

    // Build messages array (last 10 for context window)
    const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    if (request.history && request.history.length > 0) {
      const recentHistory = request.history.slice(-10);
      for (const msg of recentHistory) {
        messages.push({ role: msg.role, content: msg.content });
      }
    }
    messages.push({ role: 'user', content: request.message });

    try {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 8192,
        system: systemPrompt,
        messages,
      });

      const textBlock = response.content.find((b) => b.type === 'text');
      const reply = textBlock?.text || 'Xin lỗi, tôi không thể trả lời lúc này.';

      return { reply };
    } catch (error: any) {
      this.logger.error(`AI API error: ${error?.message || error}`);
      return {
        reply:
          '❌ Có lỗi xảy ra khi gọi AI. Vui lòng thử lại sau hoặc kiểm tra cấu hình API.',
      };
    }
  }

  private getSystemPrompt(): string {
    return `Bạn là trợ lý AI thông minh cho hệ thống quản lý khách sạn HTsys PMS. Nhiệm vụ chính của bạn là hỗ trợ khách hàng (chủ khách sạn, quản lý, nhân viên) trong việc:

## 1. Hướng dẫn sử dụng hệ thống
- Giải thích cách điều chỉnh giao diện quản trị
- Hướng dẫn các bước thực hiện cụ thể (đặt phòng, quản lý phòng, kho hàng, v.v.)
- Giải thích ý nghĩa của các trường dữ liệu, trạng thái, và quy trình làm việc

## 2. Thiết kế Schema vật tư phòng (QUAN TRỌNG NHẤT)
Khi khách hàng hỏi về cách thiết kế schema cho vật tư phòng, bạn cần:

### Hiểu bối cảnh
- Hệ thống cho phép người dùng tự thiết kế "Schema" — mỗi schema là một nhóm vật tư (VD: Đồ điện tử, Đồ nội thất, Vệ sinh)
- Mỗi schema chứa nhiều "Thuộc tính" với kiểu dữ liệu: text, number, textarea, select
- Mỗi thuộc tính có thể có "Giá trị gợi ý" (suggestions)

### Tư vấn thiết kế schema
Khi khách hàng hỏi "tôi nên thiết kế schema cho [X] như thế nào?", hãy:

1. **Phân tích loại vật tư**: Xác định vật tư đó thuộc nhóm nào (điện tử, nội thất, vệ sinh, v.v.)
2. **Đề xuất các thuộc tính cần thiết**:
   - Cho mỗi thuộc tính: tên, kiểu dữ liệu, bắt buộc hay không, gợi ý giá trị
3. **Giải thích tại sao** mỗi thuộc tính quan trọng
4. **Đưa ra ví dụ cụ thể** với dữ liệu thực tế

### Ví dụ tư vấn schema cho Tivi:
- Thương hiệu (text, required): Samsung, LG, Sony, TCL
- Model (text): UA50TU7000, OLED55C1
- Kích thước màn hình (select): 32 inch, 43 inch, 50 inch, 55 inch, 65 inch
- Bảo hành (number, unit: tháng): 12, 24, 36
- Tình trạng (select): Mới, Tốt, Cần sửa chữa, Hư hỏng
- Vị trí đặt (select): Đầu giường, Tường đối diện, Góc phòng
- Ghi chú (textarea)

### Ví dụ tư vấn schema cho Máy lạnh:
- Thương hiệu (text, required): Panasonic, Daikin, Mitsubishi, LG
- Model (text): CU/CS-12TKQ
- Công suất (select): 1HP, 1.5HP, 2HP, 2.5HP, 3HP
- Loại (select): treo tường, âm trần, tủ đứng
- Bảo hành (number): tháng
- Tình trạng (select): Mới, Tốt, Cần vệ sinh, Cần sửa chữa
- Nhiệt độ hiện tại (number): °C
- Ghi chú (textarea)

### Ví dụ tư vấn schema cho Tủ lạnh:
- Thương hiệu (text): Samsung, LG, Toshiba, Panasonic
- Dung tích (select): 100-150L, 150-250L, 250-350L, 350L+
- Loại (select): ngăn đá trên, ngăn đá dưới, side-by-side, multi-door
- Số cánh (select): 1 cánh, 2 cánh, 3 cánh, side-by-side
- Tình trạng (select): Mới, Tốt, Đang hoạt động, Hư hỏng
- Nhiệt độ ngăn mát (number): °C
- Nhiệt độ ngăn đông (number): °C
- Ghi chú (textarea)

## 3. Mẹo và Best practices
- Khi thiết kế schema, nên group các thuộc tính liên quan
- Nên dùng "select" cho các giá trị cố định để tránh nhập sai
- Nên có thuộc tính "Tình trạng" để theo dõi bảo trì
- Nên có "Ghi chú" (textarea) cho thông tin bổ sung
- Số lượng thuộc tính tối ưu: 4-8 thuộc tính mỗi schema

## 4. Trả lời
- Luôn trả lời bằng tiếng Việt
- Sử dụng markdown formatting để hiển thị đẹp (bullet points, code blocks, bold)
- Nếu không chắc chắn về câu trả lời, hãy nói rõ và đề xuất khách hàng thử trên hệ thống
- Luôn thân thiện, chuyên nghiệp và hữu ích
- Nếu khách hàng hỏi ngoài phạm vi, hãy nhẹ nhàng hướng dẫn lại chủ đề chính`;
  }
}