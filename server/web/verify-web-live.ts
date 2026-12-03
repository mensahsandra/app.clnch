/**
 * Optional Live-API Manual Verification Script.
 * Uses real external provider credits ONLY when executed explicitly with `--live`.
 * Skips providers whose API keys are not configured.
 */
import 'dotenv/config';
import {
  routeWebIntelligence,
  discoverAlexandriaTools,
  getWebHealthSnapshot,
} from '../web-intelligence';

async function runLiveChecks(): Promise<void> {
  if (!process.argv.includes('--live')) {
    console.log('Skipped live API checks. Pass "--live" (`npm run test:web:live`) to run against configured external APIs.');
    return;
  }

  console.log('=== CLNCH Live Web Intelligence Verification ===\n');

  if (process.env.FIRECRAWL_API_KEY) {
    console.log('1. Testing Firecrawl v2 extraction against https://example.com ...');
    const fc = await routeWebIntelligence({ url: 'https://example.com', intent: 'url_extraction', allowFallback: false });
    console.log(`   Status: ${fc.status}, Provider: ${fc.provider}, Length: ${fc.content.length}`);

    console.log('2. Testing Firecrawl Alexandria discovery (0 credits) for "startup funding" ...');
    const alex = await discoverAlexandriaTools('startup funding', { toolDetail: 'full', limit: 3 });
    console.log(`   Success: ${alex.success}, Discovered tools: ${alex.tools.length}`);
  } else {
    console.log('1-2. Firecrawl skipped (FIRECRAWL_API_KEY not set).');
  }

  if (process.env.TAVILY_API_KEY) {
    console.log('3. Testing Tavily web discovery ...');
    const tav = await routeWebIntelligence({ query: 'Thiel Fellowship eligibility', intent: 'web_discovery', maxResults: 3 });
    console.log(`   Status: ${tav.status}, Sources: ${tav.sources?.length ?? 0}`);
  } else {
    console.log('3. Tavily skipped (TAVILY_API_KEY not set).');
  }

  if (process.env.TINYFISH_API_KEY) {
    console.log('4. Testing TinyFish read-only interaction against https://example.com ...');
    const tf = await routeWebIntelligence({
      url: 'https://example.com',
      intent: 'browser_interaction',
      interactionGoal: 'Extract the main heading and paragraph text',
      allowFallback: false,
    });
    console.log(`   Status: ${tf.status}, Length: ${tf.content.length}`);
  } else {
    console.log('4. TinyFish skipped (TINYFISH_API_KEY not set).');
  }

  console.log('\nHealth Snapshot:', JSON.stringify(getWebHealthSnapshot(), null, 2));
}

runLiveChecks().catch((err) => {
  console.error('Live check error:', err);
  process.exit(1);
});
