import { ollamaClient } from './ollama-client';
import { prompts, MarketData } from './prompts';

export interface AIResponse {
  action: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  reason: string;
  riskLevel: 'low' | 'medium' | 'high';
  analysis?: string;
  keyFactors?: string[];
  timestamp: number;
}

export interface SentimentResponse {
  sentiment: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  summary: string;
  keyPoints?: string[];
}

export class AIAnalyzer {
  /**
   * Анализ рынка с помощью AI
   */
  async analyzeMarket(data: MarketData): Promise<AIResponse> {
    const startTime = Date.now();

    try {
      console.log(`🤖 [${data.symbol}] Анализ рынка...`);

      const prompt = prompts.buildAnalysisPrompt(data);
      const response = await ollamaClient.generate(prompt);

      const parsed = this.parseAIResponse(response);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      console.log(`✅ [${data.symbol}] AI ответил за ${elapsed}с: ${parsed.action} (${parsed.confidence}%)`);

      return {
        ...parsed,
        timestamp: Date.now()
      };
    } catch (error: any) {
      console.error(`❌ Ошибка AI анализа: ${error.message}`);
      return {
        action: 'HOLD',
        confidence: 0,
        reason: `Ошибка AI: ${error.message}`,
        riskLevel: 'high',
        timestamp: Date.now()
      };
    }
  }

  /**
   * Анализ настроений рынка по новостям
   */
  async analyzeSentiment(news: string[]): Promise<SentimentResponse> {
    try {
      const prompt = prompts.buildSentimentPrompt(news);
      const response = await ollamaClient.generate(prompt);

      return this.parseSentimentResponse(response);
    } catch (error: any) {
      console.error(`❌ Ошибка анализа настроений: ${error.message}`);
      return {
        sentiment: 'neutral',
        confidence: 0,
        summary: `Ошибка: ${error.message}`
      };
    }
  }

  /**
   * Комбинированный анализ: техника + новости
   */
  async fullAnalysis(data: MarketData): Promise<{
    technical: AIResponse;
    sentiment?: SentimentResponse;
    finalDecision: AIResponse;
  }> {
    // Технический анализ
    const technical = await this.analyzeMarket(data);

    // Анализ настроений (если есть новости)
    let sentiment: SentimentResponse | undefined;
    if (data.news && data.news.length > 0) {
      sentiment = await this.analyzeSentiment(data.news);
    }

    // Финальное решение с учётом настроений
    const finalDecision = this.combineAnalysis(technical, sentiment);

    return {
      technical,
      sentiment,
      finalDecision
    };
  }

  /**
 * 🔥 Анализ с кастомным промптом (для мониторинга)
 */
  async analyzeWithPrompt(prompt: string): Promise<any> {
    try {
      const response = await ollamaClient.generate(prompt);

      // Парсим JSON из ответа
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('AI не вернул JSON');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        action: parsed.action || 'HOLD',
        confidence: parsed.confidence || 50,
        reason: parsed.reason || 'Нет обоснования',
        riskLevel: parsed.riskLevel || 'medium',
        newSl: parsed.newSl || null,
        newTp: parsed.newTp || null,
        analysis: parsed.analysis || parsed.reason
      };
    } catch (error: any) {
      console.error(`Ошибка analyzeWithPrompt: ${error.message}`);
      return {
        reason: `Ошибка analyzeWithPrompt: ${error.message}`,
      };
    }
  }

  /**
   * Объединение технического анализа и настроений
   */
  private combineAnalysis(
    technical: AIResponse,
    sentiment?: SentimentResponse
  ): AIResponse {
    if (!sentiment) {
      return technical;
    }

    // Если настроения противоречат техническому анализу — снижаем уверенность
    const sentimentConflict =
      (technical.action === 'BUY' && sentiment.sentiment === 'bearish') ||
      (technical.action === 'SELL' && sentiment.sentiment === 'bullish');

    if (sentimentConflict) {
      return {
        ...technical,
        confidence: Math.max(0, technical.confidence - 20),
        reason: `${technical.reason} (Но настроения рынка: ${sentiment.sentiment})`,
        riskLevel: 'high'
      };
    }

    // Если настроения подтверждают — повышаем уверенность
    const sentimentConfirm =
      (technical.action === 'BUY' && sentiment.sentiment === 'bullish') ||
      (technical.action === 'SELL' && sentiment.sentiment === 'bearish');

    if (sentimentConfirm) {
      return {
        ...technical,
        confidence: Math.min(100, technical.confidence + 10),
        reason: `${technical.reason} (Подтверждено настроениями: ${sentiment.sentiment})`
      };
    }

    return technical;
  }

  /**
   * Парсинг ответа AI в структурированный формат
   */
  private parseAIResponse(text: string): Omit<AIResponse, 'timestamp'> {
    try {
      // Ищем JSON в ответе
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('JSON не найден в ответе');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        action: this.normalizeAction(parsed.action),
        confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 50)),
        reason: String(parsed.reason || 'Нет обоснования'),
        riskLevel: this.normalizeRisk(parsed.riskLevel),
        analysis: String(parsed.analysis || ''),
        keyFactors: Array.isArray(parsed.keyFactors) ? parsed.keyFactors : []
      };
    } catch (e: any) {
      console.error(`❌ Ошибка парсинга: ${e.message}`);
      return {
        action: 'HOLD',
        confidence: 0,
        reason: `Ошибка парсинга: ${e.message}`,
        riskLevel: 'high',
        analysis: text.substring(0, 500)
      };
    }
  }

  /**
   * Парсинг ответа анализа настроений
   */
  private parseSentimentResponse(text: string): SentimentResponse {
    try {
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('JSON не найден');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        sentiment: this.normalizeSentiment(parsed.sentiment),
        confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 50)),
        summary: String(parsed.summary || ''),
        keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints : []
      };
    } catch (e: any) {
      return {
        sentiment: 'neutral',
        confidence: 0,
        summary: `Ошибка: ${e.message}`
      };
    }
  }

  private normalizeAction(action: any): 'BUY' | 'SELL' | 'HOLD' {
    const normalized = String(action).toUpperCase();
    if (['BUY', 'LONG'].includes(normalized)) return 'BUY';
    if (['SELL', 'SHORT'].includes(normalized)) return 'SELL';
    return 'HOLD';
  }

  private normalizeRisk(risk: any): 'low' | 'medium' | 'high' {
    const normalized = String(risk).toLowerCase();
    if (['low', 'низкий'].includes(normalized)) return 'low';
    if (['high', 'высокий'].includes(normalized)) return 'high';
    return 'medium';
  }

  private normalizeSentiment(sentiment: any): 'bullish' | 'bearish' | 'neutral' {
    const normalized = String(sentiment).toLowerCase();
    if (['bullish', 'бычий', 'позитивный'].includes(normalized)) return 'bullish';
    if (['bearish', 'медвежий', 'негативный'].includes(normalized)) return 'bearish';
    return 'neutral';
  }
}

export const aiAnalyzer = new AIAnalyzer();