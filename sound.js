export class SoundManager {
    constructor() {
        this.ctx = null;
        this.engineOsc = null;
        this.engineGain = null;
        this.noiseNode = null;
        this.initialized = false;
        this.masterVolume = 0.5;
    }

    init() {
        if (this.initialized) return;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioContext();
        this.initialized = true;
        this.startEngineSound();
    }

    startEngineSound() {
        if (!this.ctx) return;

        // Main engine tone
        this.engineOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.value = 50; // Low rumble

        // White noise for air/thrust texture
        const bufferSize = 2 * this.ctx.sampleRate;
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        this.noiseNode = this.ctx.createBufferSource();
        this.noiseNode.buffer = buffer;
        this.noiseNode.loop = true;

        // Gain node to control volume
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.1;

        // Filter the noise
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 400;

        // Connect graph
        this.engineOsc.connect(this.engineGain);
        this.noiseNode.connect(filter);
        filter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);

        this.engineOsc.start();
        this.noiseNode.start();
    }

    setEngineThrottle(throttle) {
        if (!this.initialized) this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();

        if (!this.engineOsc || !this.engineGain) return;

        // Modulate pitch and volume based on throttle
        const freq = 60 + throttle * 120; // 60Hz idle -> 180Hz max
        this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.1);

        const vol = 0.1 + throttle * 0.3; // 0.1 idle -> 0.4 max
        this.engineGain.gain.setTargetAtTime(vol * this.masterVolume, this.ctx.currentTime, 0.1);
    }

    play(type) {
        if (!this.initialized) this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();

        const t = this.ctx.currentTime;
        const gain = this.ctx.createGain();
        gain.connect(this.ctx.destination);

        switch (type) {
            case 'shoot':
                // Gunfire: short burst of noise + square wave
                const osc = this.ctx.createOscillator();
                osc.type = 'square';
                osc.frequency.setValueAtTime(150, t);
                osc.frequency.exponentialRampToValueAtTime(50, t + 0.08);

                gain.gain.setValueAtTime(0.3 * this.masterVolume, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 0.1);

                osc.connect(gain);
                osc.start(t);
                osc.stop(t + 0.1);
                break;

            case 'missile':
                // Missile launch: sweeping filter noise
                const noise = this.ctx.createBufferSource();
                const bSize = this.ctx.sampleRate;
                const buf = this.ctx.createBuffer(1, bSize, this.ctx.sampleRate);
                const d = buf.getChannelData(0);
                for (let i = 0; i < bSize; i++) d[i] = Math.random() * 2 - 1;
                noise.buffer = buf;

                const filter = this.ctx.createBiquadFilter();
                filter.type = 'lowpass';
                filter.frequency.setValueAtTime(200, t);
                filter.frequency.exponentialRampToValueAtTime(3000, t + 0.5);

                gain.gain.setValueAtTime(0.5 * this.masterVolume, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 1.0);

                noise.connect(filter);
                filter.connect(gain);
                noise.start(t);
                noise.stop(t + 1.0);
                break;

            case 'explosion':
                // Explosion: low freq rumble + noise decay
                const expOsc = this.ctx.createOscillator();
                expOsc.type = 'sawtooth';
                expOsc.frequency.setValueAtTime(100, t);
                expOsc.frequency.exponentialRampToValueAtTime(10, t + 0.5);

                const expNoise = this.ctx.createBufferSource();
                const ebSize = this.ctx.sampleRate;
                const eBuf = this.ctx.createBuffer(1, ebSize, this.ctx.sampleRate);
                const ed = eBuf.getChannelData(0);
                for (let i = 0; i < ebSize; i++) ed[i] = Math.random() * 2 - 1;
                expNoise.buffer = eBuf;

                gain.gain.setValueAtTime(0.8 * this.masterVolume, t);
                gain.gain.exponentialRampToValueAtTime(0.01, t + 1.2);

                expOsc.connect(gain);
                expNoise.connect(gain);
                expOsc.start(t);
                expOsc.stop(t + 1.5);
                expNoise.start(t);
                expNoise.stop(t + 1.5);
                break;

            case 'lock':
                // Lock beep: high sine wave
                const beep = this.ctx.createOscillator();
                beep.type = 'sine';
                beep.frequency.setValueAtTime(1200, t);
                gain.gain.setValueAtTime(0.2 * this.masterVolume, t);
                gain.gain.linearRampToValueAtTime(0, t + 0.08);
                beep.connect(gain);
                beep.start(t);
                beep.stop(t + 0.08);
                break;
        }
    }
}
