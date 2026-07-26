import prisma from '../config/database';
import { KnowledgeBaseService } from './knowledgeBase.service';

export interface EvalQuery {
  query: string;
  expectedDocumentTitles?: string[];
  expectedChunkIds?: string[];
}

export interface EvalResult {
  query: string;
  latencyMs: number;
  topResults: { title: string; chunkId: string; score: number }[];
  ranks: number[];
  hitAtK: Record<number, boolean>;
  recallAtK: Record<number, number>;
  precisionAtK: Record<number, number>;
  mrr: number;
}

export interface EvalSummary {
  queryCount: number;
  avgLatencyMs: number;
  recallAtK: Record<number, number>;
  precisionAtK: Record<number, number>;
  hitRateAtK: Record<number, number>;
  mrr: number;
}

export interface EvalReport {
  mode: string;
  k: number[];
  summary: EvalSummary;
  results: EvalResult[];
}

export class KnowledgeBaseEvaluationService {
  private kb = new KnowledgeBaseService();

  async evaluate(queries: EvalQuery[], k: number[] = [1, 3, 5, 10]): Promise<EvalReport> {
    const sortedK = [...new Set(k)].sort((a, b) => a - b);
    const maxK = sortedK[sortedK.length - 1];

    const runQuery = async (q: EvalQuery): Promise<EvalResult> => {
      const start = Date.now();
      const searchResults = await this.kb.search({ query: q.query, limit: maxK, minScore: 0.05 });
      const latencyMs = Date.now() - start;

      const topResults = searchResults.map((r) => ({
        title: r.document.title,
        chunkId: r.chunkId,
        score: r.score,
      }));

      const expectedTitles = new Set((q.expectedDocumentTitles || []).map((t) => t.trim()).filter(Boolean));
      const expectedChunkIds = new Set((q.expectedChunkIds || []).filter(Boolean));

      const matchedRanks: number[] = [];
      const matchedIds = new Set<string>();
      topResults.forEach((r, idx) => {
        const rank = idx + 1;
        let matchedId: string | null = null;
        if (expectedChunkIds.has(r.chunkId)) {
          matchedId = r.chunkId;
        } else if (expectedTitles.has(r.title)) {
          matchedId = r.title;
        }
        if (matchedId && !matchedIds.has(matchedId)) {
          matchedIds.add(matchedId);
          matchedRanks.push(rank);
        }
      });

      const firstRank = matchedRanks.length > 0 ? Math.min(...matchedRanks) : 0;
      const mrr = firstRank > 0 ? 1 / firstRank : 0;

      const hitAtK: Record<number, boolean> = {};
      const recallAtK: Record<number, number> = {};
      const precisionAtK: Record<number, number> = {};

      const totalExpected = Math.max(1, expectedTitles.size + expectedChunkIds.size);

      for (const ki of sortedK) {
        const found = matchedRanks.filter((r) => r <= ki).length;
        hitAtK[ki] = found > 0;
        recallAtK[ki] = found / totalExpected;
        precisionAtK[ki] = found / ki;
      }

      return {
        query: q.query,
        latencyMs,
        topResults,
        ranks: matchedRanks,
        hitAtK,
        recallAtK,
        precisionAtK,
        mrr,
      };
    };

    const results = await Promise.all(queries.map(runQuery));

    const summary: EvalSummary = {
      queryCount: results.length,
      avgLatencyMs: results.length ? results.reduce((a, r) => a + r.latencyMs, 0) / results.length : 0,
      recallAtK: {},
      precisionAtK: {},
      hitRateAtK: {},
      mrr: results.length ? results.reduce((a, r) => a + r.mrr, 0) / results.length : 0,
    };

    for (const ki of sortedK) {
      summary.recallAtK[ki] = results.length
        ? results.reduce((a, r) => a + (r.recallAtK[ki] || 0), 0) / results.length
        : 0;
      summary.precisionAtK[ki] = results.length
        ? results.reduce((a, r) => a + (r.precisionAtK[ki] || 0), 0) / results.length
        : 0;
      summary.hitRateAtK[ki] = results.length
        ? results.filter((r) => r.hitAtK[ki]).length / results.length
        : 0;
    }

    return { mode: 'manual', k: sortedK, summary, results };
  }

  async autoGenerateQueries(limit = 20): Promise<EvalQuery[]> {
    const chunks = await prisma.knowledgeBaseChunk.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { document: { select: { title: true } } },
    });

    const queries: EvalQuery[] = [];
    for (const chunk of chunks) {
      const text = chunk.content?.trim();
      if (!text) continue;
      // Use the first sentence/line as a naive query; expected title is the source document.
      const line = text.split(/[。\.\n]/).find((l: string) => l.trim().length >= 8)?.trim() || text.slice(0, 60);
      const query = line.length > 120 ? line.slice(0, 120) + '...' : line;
      queries.push({
        query,
        expectedDocumentTitles: [chunk.document.title],
      });
    }

    return queries;
  }
}
