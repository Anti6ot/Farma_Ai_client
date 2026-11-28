import express from 'express';
import cors from 'cors';
import { config } from './config';
import { aiAnalyzer } from './ai/analyzer';
import { ollamaClient } from './ai/ollama-client';
import { MarketData, buildMonitorPrompt } from './ai/prompts';
import PQueue from 'p-queue';
import * as os from 'os';

const aiQueue = new PQueue({ concurrency: 2 });
const app = express();
const HOST = process.env.HOST || '0.0.0.0';

// Метрики для мониторинга
const metrics = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  totalResponseTime: 0,
  requestsByEndpoint: {} as Record<string, number>,
  errorsByType: {} as Record<string, number>,
  startTime: Date.now()
};

function recordRequest(endpoint: string, responseTime: number, success: boolean, errorType?: string) {
  metrics.totalRequests++;
  metrics.totalResponseTime += responseTime;
  metrics.requestsByEndpoint[endpoint] = (metrics.requestsByEndpoint[endpoint] || 0) + 1;

  if (success) {
    metrics.successfulRequests++;
  } else {
    metrics.failedRequests++;
    if (errorType) {
      metrics.errorsByType[errorType] = (metrics.errorsByType[errorType] || 0) + 1;
    }
  }
}

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Опциональная защита: если задан AI_API_TOKEN, /api/* требует Bearer-токен
const AI_API_TOKEN = process.env.AI_API_TOKEN;
if (AI_API_TOKEN) {
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${AI_API_TOKEN}`) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
    }
    next();
  });
}

// 🔒 Безопасность: если слушаем НЕ только localhost и токен не задан — громкое предупреждение
const isLoopbackOnly = HOST === '127.0.0.1' || HOST === 'localhost' || HOST === '::1';
if (!isLoopbackOnly && !AI_API_TOKEN) {
  console.warn('');
  console.warn('⚠️  ВАЖНО: сервис слушает на ' + HOST + ' (доступен из сети), но AI_API_TOKEN не задан!');
  console.warn('    Любой в этой сети сможет использовать ваш AI без авторизации.');
  console.warn('    Задайте AI_API_TOKEN в .env (случайная строка 32+ символов).');
  console.warn('');
}

// Логирование запросов + замер времени
app.use((req, res, next) => {
  const startTime = Date.now();

  console.log(`\n[${new Date().toISOString()}] ${req.method} ${req.path}`);
  if (req.body && Object.keys(req.body).length > 0) {
    console.log('Body:', JSON.stringify(req.body).substring(0, 200));
  }

  res.on('finish', () => {
    const responseTime = Date.now() - startTime;
    console.log(`✅ Response: ${res.statusCode} | Time: ${responseTime}ms`);
  });

  next();
});

// Health check
app.get('/health', async (req, res) => {
  try {
    const ok = await ollamaClient.healthCheck();
    res.json({
      status: 'ok',
      ollama: ok ? 'connected' : 'disconnected',
      model: config.OLLAMA_MODEL,
      uptime: Math.floor(process.uptime()),
      timestamp: Date.now()
    });
  } catch (error: any) {
    res.status(500).json({ status: 'error', error: error.message });
  }
});

// Метрики
app.get('/metrics', (req, res) => {
  const avgResponseTime = metrics.totalRequests > 0
    ? (metrics.totalResponseTime / metrics.totalRequests).toFixed(2)
    : 0;

  res.json({
    uptime: Math.floor((Date.now() - metrics.startTime) / 1000),
    totalRequests: metrics.totalRequests,
    successfulRequests: metrics.successfulRequests,
    failedRequests: metrics.failedRequests,
    successRate: metrics.totalRequests > 0
      ? ((metrics.successfulRequests / metrics.totalRequests) * 100).toFixed(2) + '%'
      : '0%',
    avgResponseTime: `${avgResponseTime}ms`,
    requestsByEndpoint: metrics.requestsByEndpoint,
    errorsByType: metrics.errorsByType
  });
});

// Список моделей Ollama
app.get('/models', async (req, res) => {
  const startTime = Date.now();
  try {
    const models = await ollamaClient.listModels();
    recordRequest('/models', Date.now() - startTime, true);
    res.json({ models });
  } catch (error: any) {
    recordRequest('/models', Date.now() - startTime, false, 'models_error');
    res.status(500).json({ error: error.message });
  }
});

// Анализ рынка
app.post('/api/analyze', async (req, res) => {
  const startTime = Date.now();
  try {
    const { symbol, price, technicalIndicators, news } = req.body;

    if (!symbol) {
      return res.status(400).json({
        error: 'Missing required field: symbol',
        example: { symbol: 'BTCUSDT', price: 67500, technicalIndicators: { rsi: 35 } }
      });
    }

    if (!price || typeof price !== 'number') {
      return res.status(400).json({ error: 'Missing or invalid field: price (must be a number)' });
    }

    if (!technicalIndicators || typeof technicalIndicators !== 'object') {
      return res.status(400).json({ error: 'Missing or invalid field: technicalIndicators (must be an object)' });
    }

    const data: MarketData = {
      symbol: String(symbol).toUpperCase(),
      price: Number(price),
      technicalIndicators,
      news: Array.isArray(news) ? news : undefined
    };

    console.log(`🤖 Анализ ${data.symbol} @ $${data.price}`);

    const result = await aiQueue.add(async () => {
      return await aiAnalyzer.analyzeMarket(data);
    });

    const responseTime = Date.now() - startTime;
    recordRequest('/api/analyze', responseTime, true);

    console.log(`✅ Результат: ${result.action} (${result.confidence}%) за ${responseTime}ms`);
    res.json(result);
  } catch (error: any) {
    const responseTime = Date.now() - startTime;
    recordRequest('/api/analyze', responseTime, false, error.name || 'unknown_error');

    console.error('❌ Error in /api/analyze:', error);

    let errorMessage = error.message;
    if (error.message?.includes('ECONNREFUSED') || error.message?.includes('OLLAMA')) {
      errorMessage = 'Ollama недоступна. Проверьте: 1) ollama serve запущен 2) OLLAMA_ENDPOINT в .env корректный';
    } else if (error.message?.includes('timeout')) {
      errorMessage = `AI не ответил за ${config.AI_TIMEOUT}ms. Попробуйте увеличить AI_TIMEOUT или использовать более быструю модель`;
    }

    res.status(500).json({ error: errorMessage, responseTime: `${responseTime}ms` });
  }
});

// Полный анализ (техника + новости)
app.post('/api/full-analysis', async (req, res) => {
  const startTime = Date.now();
  try {
    const { symbol, price, technicalIndicators, news } = req.body;

    if (!symbol || !price || !technicalIndicators) {
      return res.status(400).json({ error: 'Missing required fields: symbol, price, technicalIndicators' });
    }

    const data: MarketData = {
      symbol: String(symbol).toUpperCase(),
      price: Number(price),
      technicalIndicators,
      news: Array.isArray(news) ? news : undefined
    };

    const result = await aiQueue.add(async () => aiAnalyzer.fullAnalysis(data));
    recordRequest('/api/full-analysis', Date.now() - startTime, true);
    res.json(result);
  } catch (error: any) {
    recordRequest('/api/full-analysis', Date.now() - startTime, false, error.name || 'unknown_error');
    console.error('❌ Error in /api/full-analysis:', error);
    res.status(500).json({ error: error.message });
  }
});

// Анализ настроений по новостям
app.post('/api/sentiment', async (req, res) => {
  const startTime = Date.now();
  try {
    const { news } = req.body;

    if (!news || !Array.isArray(news) || news.length === 0) {
      return res.status(400).json({ error: 'Missing or invalid field: news (must be a non-empty array)' });
    }

    const result = await aiAnalyzer.analyzeSentiment(news);
    recordRequest('/api/sentiment', Date.now() - startTime, true);
    res.json(result);
  } catch (error: any) {
    recordRequest('/api/sentiment', Date.now() - startTime, false, error.name || 'unknown_error');
    console.error('❌ Error in /api/sentiment:', error);
    res.status(500).json({ error: error.message });
  }
});

// Мониторинг открытой позиции
app.post('/api/monitor', async (req, res) => {
  const startTime = Date.now();
  try {
    const { symbol, position, technicalIndicators, news } = req.body;

    if (!symbol || !position) {
      return res.status(400).json({
        error: 'Missing required fields: symbol, position',
        example: {
          symbol: 'SOLUSDT',
          position: {
            side: 'Buy',
            entryPrice: '71.00',
            currentPrice: '73.00',
            pnlPercent: '2.82',
            pnlUsdt: '1.50',
            currentSl: '68.58',
            currentTp: '74.98',
            leverage: 5,
            timeInPosition: '45 мин'
          },
          technicalIndicators: { rsi_14: '55', ema_50: '70000' }
        }
      });
    }

    console.log(`\n🔍 Мониторинг ${symbol} | PnL: ${position.pnlPercent}%`);

    const prompt = buildMonitorPrompt(symbol, position, technicalIndicators);

    const result = await aiQueue.add(async () => {
      return await aiAnalyzer.analyzeWithPrompt(prompt);
    });

    const responseTime = Date.now() - startTime;
    recordRequest('/api/monitor', responseTime, true);

    console.log(`✅ Мониторинг: ${result.action} (${result.confidence}%) за ${responseTime}ms`);
    res.json(result);
  } catch (error: any) {
    recordRequest('/api/monitor', Date.now() - startTime, false, error.name || 'unknown_error');
    console.error('❌ Error in /api/monitor:', error);
    res.status(500).json({ error: error.message });
  }
});

// Обработчик 404
app.use((req, res) => {
  res.status(404).json({
    error: `Endpoint not found: ${req.method} ${req.path}`,
    availableEndpoints: [
      'GET /health',
      'GET /models',
      'GET /metrics',
      'POST /api/monitor',
      'POST /api/analyze',
      'POST /api/full-analysis',
      'POST /api/sentiment'
    ]
  });
});

// Обработчик ошибок
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Запуск сервера
const PORT = config.PORT;

function listNetworkAddresses(): string[] {
  const result: string[] = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        result.push(`http://${net.address}:${PORT}  (${name})`);
      }
    }
  }
  return result;
}

app.listen(PORT, HOST, () => {
  console.log(`\n🤖 Farma AI Client запущен на ${HOST}:${PORT}`);
  console.log(`🧠 Модель: ${config.OLLAMA_MODEL}`);
  console.log(`🔗 Ollama: ${config.OLLAMA_ENDPOINT}`);
  console.log(`🔐 AI_API_TOKEN: ${AI_API_TOKEN ? 'задан ✅' : 'НЕ задан ⚠️'}`);
  console.log(`\n🌐 Доступные адреса (для Tailscale — используй 100.x.x.x):`);
  const addrs = listNetworkAddresses();
  if (addrs.length === 0) console.log(`   (внешних интерфейсов не найдено)`);
  for (const a of addrs) console.log(`   ${a}`);
  console.log(`\n📡 Endpoints:`);
  console.log(`   GET  /health          - Проверка статуса`);
  console.log(`   GET  /models          - Список моделей Ollama`);
  console.log(`   GET  /metrics         - Статистика работы`);
  console.log(`   POST /api/analyze     - Анализ рынка`);
  console.log(`   POST /api/monitor     - Мониторинг позиции\n`);
});
