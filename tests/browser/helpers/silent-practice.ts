import type {Page} from '@playwright/test';

export async function isolatePracticeAudio(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {configurable: true, value: {
      getVoices: () => [], speak() {}, cancel() {}, addEventListener() {}, removeEventListener() {},
    }});
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.muted = true;
      return play.call(this);
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination: AudioNode | AudioParam, ...ports: number[]) {
      if (destination instanceof AudioDestinationNode) {
        const silent = this.context.createGain();
        silent.gain.value = 0;
        Reflect.apply(connect, silent, [destination]);
        destination = silent;
      }
      return Reflect.apply(connect, this, [destination, ...ports]);
    } as typeof AudioNode.prototype.connect;
  });
}
