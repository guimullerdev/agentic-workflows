// After a capture run: gallery + summary.md, out/index.html → latest run, old runs pruned.
import tour from './lib.cjs';

export default async function teardown() {
  const file = tour.finishRun();
  if (file) console.log('\nui-tour gallery: ' + file + '\nui-tour summary: ' + file.replace(/index\.html$/, 'summary.md'));
}
