import * as dotenv from 'dotenv';
dotenv.config();

export const config = {
  // Ollama (локальная модель пользователя)
  OLLAMA_ENDPOINT: process.env.OLLAMA_ENDPOINT || 'http://localhost:11434',
  OLLAMA_MODEL: process.env.OLLAMA_MODEL || 'qwen2.5:7b',

  // Сервер
  PORT: parseInt(process.env.PORT || '3001'),

  // Таймаут запроса к модели, мс
  AI_TIMEOUT: parseInt(process.env.AI_TIMEOUT || '60000'),
};
