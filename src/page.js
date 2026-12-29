// Everything on the page that is not the 3D picture: buttons, the word list, the scoreboard, hints, the end sheet.
import { clamp } from './math.js';
import { saved } from './save.js';
import { WORDS } from './words.js';

const GAME_URL = 'https://hiteshdua.com/games/free-kick/';
const RESULTS = {
  goal: 'Goal',
  save: 'Saved',
  wall: 'Blocked by the wall',
  post: 'Off the post',
  over: 'Over the bar',
  wide: 'Wide',
  short: 'Too soft',
};

export const $ = selector => document.querySelector(selector);

function element(html) {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div.firstElementChild;
}

// Starts an animation again, even if it is still running
function restart(node, name) {
  node.classList.remove(name);
  void node.offsetWidth;
  node.classList.add(name);
}

export class Page {
  constructor(game) {
    this.game = game;
    this.labels = [];
    this.build();
    this.listen();
    this.showSound();
    this.showProgress();
  }

  build() {
    $('#ticks').innerHTML = '<b>00</b>' + '<i></i>'.repeat(12) + '<b>12</b>';
    WORDS.forEach(([name, what], i) => {
      const number = String(i + 1).padStart(2, '0');
      $('#words ol').append(
        element(
          `<li><button role="switch" aria-checked="false" data-word="${i + 1}"><span class="n">${number}</span><span class="t"><b>${name}</b><small>${what}</small></span><span class="s"></span></button></li>`,
        ),
      );
    });
  }

  listen() {
    const { game } = this;
    const click = (selector, action) =>
      $(selector).addEventListener('click', e => {
        e.preventDefault();
        game.sound.start();
        game.sound.tick();
        action();
      });
    click('#play', () => game.leaveTitle(game.unlocked >= 12 ? 'free' : 'build'));
    click('#skip', () => {
      if (game.unlocked < 12) return game.leaveTitle('free');
      game.unlocked = 0;
      game.taken = 0;
      game.leaveTitle('build');
    });
    click('#soundButton', () => {
      game.sound.mute(game.sound.on);
      saved.set({ snd: game.sound.on ? 1 : 0 });
      this.showSound();
    });
    click('#wordsButton', () => this.toggleSheet('#words'));
    click('#words .x', () => this.toggleSheet('#words', false));
    click('#allOn', () => game.switchWord());
    click('#go', () => {
      this.toggleSheet('#end', false);
      game.startFreePlay();
    });
    click('#again', () => {
      this.toggleSheet('#end', false);
      game.startOver();
    });
    click('#share', () => this.share());
    $('#words ol').addEventListener('click', e => {
      const button = e.target.closest('button');
      if (button) game.switchWord(+button.dataset.word);
    });

    // "Hold to see before", with a finger, the mouse or a key
    const compare = $('#compare');
    const hold = on => e => {
      e.preventDefault();
      game.comparing = on;
      compare.classList.toggle('on', on);
    };
    compare.addEventListener('pointerdown', hold(true));
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur', 'keyup'])
      compare.addEventListener(type, hold(false));
    compare.addEventListener('keydown', e => {
      if (e.key === ' ' || e.key === 'Enter') hold(true)(e);
    });
    compare.addEventListener('contextmenu', e => e.preventDefault());
  }

  // ---------------------------------------------------------------- word list and top bar

  toggleSheet(selector, open) {
    const sheet = $(selector);
    open ??= !sheet.classList.contains('in');
    sheet.classList.toggle('in', open);
    sheet.inert = !open;
    if (selector !== '#words') return;
    document.body.classList.toggle('panel', open);
    if (open) this.showWords();
  }

  showWords() {
    const { unlocked, switchedOff } = this.game;
    document.querySelectorAll('#words li button').forEach((button, i) => {
      const locked = i + 1 > unlocked;
      button.classList.toggle('lock', locked);
      button.disabled = locked;
      button.setAttribute('aria-checked', !locked && !switchedOff[i + 1]);
    });
    $('#wordsNote').textContent =
      unlocked >= 12
        ? 'Switch one off and see what breaks.'
        : unlocked
          ? `${unlocked} of 12 unlocked. Score to get the next one.`
          : 'Score a goal to unlock the first one.';
    $('#allOn').hidden = !Object.values(switchedOff).some(Boolean);
  }

  showProgress() {
    const { unlocked } = this.game;
    $('#ticks b').textContent = String(unlocked).padStart(2, '0');
    document.querySelectorAll('#ticks i').forEach((tick, i) => {
      tick.classList.toggle('on', i < unlocked);
      tick.classList.toggle('now', i === unlocked - 1);
    });
    $('#ticks').setAttribute('aria-label', `${unlocked} of 12 words unlocked`);
  }

  showSound() {
    const { on } = this.game.sound;
    $('#soundButton').setAttribute('aria-pressed', on);
    $('#soundButton').classList.toggle('off', !on);
  }

  // ---------------------------------------------------------------- while you play

  showTitle() {
    const { unlocked } = this.game;
    const started = unlocked > 0 && unlocked < 12;
    $('#play').textContent = started ? `Continue at word ${unlocked + 1}` : 'Play';
    $('#skip').textContent = unlocked >= 12 ? 'Start from the first word' : 'Skip to the finished game';
  }

  showCheapScore(goals) {
    $('#cheap').innerHTML = `Score: ${goals}<br>FPS: 11`;
  }

  // change: 'g' after a goal, 'm' after a miss
  showScore(change) {
    const { best, run } = this.game;
    const top = Math.max(best, run.goals);
    $('#score .g').textContent = run.goals;
    $('#score .l').innerHTML = [0, 1, 2].map(i => `<i class="${i < run.left ? 'on' : ''}"></i>`).join('');
    $('#score .b').textContent = top;
    $('#score .bb').hidden = !top;
    if (!change) return;
    $('#score').classList.remove('g', 'm');
    restart($('#score'), change);
  }

  showResult(kick) {
    const { mode, unlocked } = this.game;
    const { cross, launch, result, setup } = kick;
    const goal = result === 'goal';
    const facts = [];
    if (goal && cross && cross[1] > 1.85 && Math.abs(cross[0]) > 2.7) facts.push('<b>Top corner</b>');
    if (setup.on.impulse) facts.push(`<b>${Math.round(launch.kmh)}</b> km/h`);
    if (setup.on.magnus && launch.bend > 0.25) facts.push(`bent <b>${launch.bend.toFixed(1)}</b> m`);

    const box = $('#result');
    box.className = goal ? 'goal' : 'miss';
    if (unlocked || (goal && mode === 'free'))
      box.innerHTML =
        `<strong>${RESULTS[result]}</strong>` +
        (facts.length ? `<span>${facts.join('<em></em>')}</span>` : '');
    else box.innerHTML = `<strong>${goal ? 'GOAL!!!' : RESULTS[result]}</strong>`;
    box.classList.toggle('cheap', unlocked === 0);
    restart(box, 'in');
    this.say(RESULTS[result]);
  }

  hideResult() {
    $('#result').classList.remove('in');
  }

  // The word that was just unlocked, letter group by letter group
  showCard(word) {
    const [name, what] = WORDS[word - 1];
    const card = $('#card');
    const box = card.querySelector('.box');
    const oneByOne = (parts, start, gap) =>
      parts.map((part, i) => `<span style="--d:${start + i * gap}s">${part}</span>`).join(' ');
    box.innerHTML = oneByOne(name.split(' '), 0.1, 0.13) + '<u></u><u></u>';
    box.style.setProperty('--n', name.length);
    card.querySelector('p').innerHTML = oneByOne(what.split(/ (?![^<]*>)/), 0.52, 0.07);
    restart(card, 'in');
    this.say(`Word ${word} of 12 unlocked: ${name}`);
  }

  hideFilmExtras() {
    for (const selector of ['#card', '#replay', '#caption']) $(selector).classList.remove('in');
    this.showLabels([]);
  }

  showHint() {
    const { stats } = this.game;
    const hint = $('#hint');
    hint.textContent = stats.shots < 2 ? 'Draw from the ball to the goal' : '';
    hint.classList.toggle('in', !!hint.textContent);
  }

  hideHint() {
    $('#hint').classList.remove('in');
  }

  toast(text) {
    const hint = $('#hint');
    hint.textContent = text;
    hint.classList.add('in');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      if (this.game.stats.shots >= 2) hint.classList.remove('in');
    }, 5200);
  }

  // Measurements that stick to a point on the pitch
  showLabels(labels) {
    const { game } = this;
    const card = $('#card');
    const top =
      labels.length && card.classList.contains('in') ? card.getBoundingClientRect().bottom + 12 : 70;
    while (this.labels.length < labels.length) {
      const node = element('<div class="label"><span></span><b></b></div>');
      this.labels.push(node);
      $('#labels').append(node);
    }
    this.labels.forEach((node, i) => {
      const label = labels[i];
      const visible = label && label.alpha > 0.01;
      const [x, y, depth] = visible ? game.project(label.at) : [0, 0, 0];
      if (!visible || depth < 0.1) {
        node.style.opacity = 0;
        return;
      }
      node.firstChild.textContent = label.name;
      node.lastChild.textContent = label.value;
      node.classList.toggle('red', !!label.red);
      node.style.opacity = label.alpha;
      const left = clamp(x, 12, game.vw - node.offsetWidth - 12);
      node.style.transform = `translate(${left}px,${clamp(y - 16, top, game.vh - 80)}px)`;
    });
  }

  // For screen readers
  say(text) {
    $('#announce').textContent = text;
  }

  // ---------------------------------------------------------------- the end sheet

  showEnd(title, text, button) {
    $('#end h2').innerHTML = title;
    $('#end p').innerHTML = text;
    $('#go').textContent = button;
    $('#rules').textContent = 'Three misses and it\u2019s over.';
    this.toggleSheet('#end', true);
    this.hideHint();
  }

  async share() {
    const { best, run } = this.game;
    const goals = run ? Math.max(best, run.goals) : 0;
    const text = goals
      ? `I scored ${goals} free kick${goals === 1 ? '' : 's'} before three misses. Beat that.`
      : 'A free kick that rebuilds itself, one word at a time.';
    const button = $('#share');
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: '12 Words, One Free Kick', text, url: GAME_URL });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${GAME_URL}`);
      button.textContent = 'Link copied';
    } catch (error) {
      if (error?.name === 'AbortError') return; // closed the share menu
      button.textContent = GAME_URL.replace(/^https:\/\/|\/$/g, '');
    }
    setTimeout(() => (button.textContent = 'Share'), 2200);
  }
}
