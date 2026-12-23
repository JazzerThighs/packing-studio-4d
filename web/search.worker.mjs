import { generate } from './core/generate.mjs';
self.onmessage = ({ data }) => {
  try {
    const result = generate(data, (progress) => self.postMessage({ progress }));
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
