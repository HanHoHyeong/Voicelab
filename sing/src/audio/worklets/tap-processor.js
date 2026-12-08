/**
 * 마이크 입력을 일정한 크기의 블록으로 잘라 메인 스레드로 보내는 AudioWorklet 프로세서.
 * 블록마다 첫 샘플의 번호(currentFrame 기준)를 함께 보내므로, 받는 쪽에서 각 샘플이
 * AudioContext 시각으로 언제 들어왔는지 정확히 알 수 있다.
 *
 * 이 파일은 번들러 변환 없이 그대로 audioWorklet.addModule()에 넘긴다(import 금지, 순수 JS).
 */
class TapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.blockSize = options.processorOptions?.blockSize ?? 960
    this.block = new Float32Array(this.blockSize)
    this.filled = 0
    this.startFrame = 0
  }

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    let offset = 0
    while (offset < channel.length) {
      if (this.filled === 0) this.startFrame = currentFrame + offset
      const count = Math.min(channel.length - offset, this.blockSize - this.filled)
      this.block.set(channel.subarray(offset, offset + count), this.filled)
      this.filled += count
      offset += count
      if (this.filled === this.blockSize) {
        const samples = this.block
        this.port.postMessage({ startFrame: this.startFrame, samples }, [samples.buffer])
        this.block = new Float32Array(this.blockSize)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('sw2-tap', TapProcessor)
