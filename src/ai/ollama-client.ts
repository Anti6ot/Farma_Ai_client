import axios from 'axios';
import { config } from '../config';

export class OllamaClient {
  private endpoint: string;
  private model: string;

  constructor() {
    this.endpoint = process.env.OLLAMA_ENDPOINT || 'http://localhost:11434';
    this.model = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
  }

  isConfigured(): boolean {
    return true; // Ollama доступен всегда (fallback на localhost)
  }

  /**
   * Проверка доступности Ollama
   */
  async healthCheck(): Promise<boolean> {
    try {
      await axios.get(`${this.endpoint}/api/tags`, { timeout: 5000 });
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * Получение списка доступных моделей
   */
  async listModels(): Promise<string[]> {
    try {
      const response = await axios.get(`${this.endpoint}/api/tags`);
      return response.data.models?.map((m: any) => m.name) || [];
    } catch (error) {
      return [];
    }
  }

  /**
   * Генерация ответа от модели
   */
  async generate(prompt: string): Promise<string> {
    const url = `${this.endpoint}/api/generate`;
    console.log(`🔗 Ollama URL: ${url}`);
    console.log(`🧠 Model: ${this.model}`);

    try {
      const response = await axios.post(
        url,
        {
          model: this.model,
          prompt: prompt,
          stream: false,
          options: {
            temperature: 0.3,
            top_p: 0.9,
            num_predict: 300,
          }
        },
        { timeout: config.AI_TIMEOUT }
      );

      return response.data.response;
    } catch (error: any) {
      console.error(`❌ Ollama error:`, error.response?.data || error.message);
      throw new Error(`Ollama error: ${error.message}`);
    }
  }
}

export const ollamaClient = new OllamaClient();