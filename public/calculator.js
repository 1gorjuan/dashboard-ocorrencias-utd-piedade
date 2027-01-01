// Neoenergia DIS-NOR-012, rev. 08 — limites térmicos de planejamento (%).
const thermalLimits = { Residencial: 150, Comercial: 130 };
const format = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
const phases = ['A', 'B', 'C'];

function readCurrent(input) {
  const value = input.value.trim();
  const current = /^[0-9]+(?:[.,][0-9]+)?$/.test(value) ? Number(value.replace(',', '.')) : NaN;
  input.setAttribute('aria-invalid', String(!Number.isFinite(current)));
  return current;
}

export function setupCalculator(section) {
  const options = {
    power: [30, 45, 75, 112.5, 150, 225, 300],
    voltage: [380, 220],
    area: Object.keys(thermalLimits)
  };
  const defaults = { power: 112.5, voltage: 380, area: 'Residencial' };
  const units = { power: ' kVA', voltage: ' V', area: '' };
  for (const field of section.querySelectorAll('fieldset')) {
    const name = field.dataset.name;
    field.insertAdjacentHTML('beforeend', options[name].map(value => `
      <label><input type="radio" name="${name}" value="${value}" ${value === defaults[name] ? 'checked' : ''}>
        <span>${String(value).replace('.', ',')}${units[name]}</span></label>`).join(''));
  }

  const selected = name => section.querySelector(`[name="${name}"]:checked`).value;
  const inputs = [...section.querySelectorAll('.currents input')];
  const readings = section.querySelector('.readings');
  const error = section.querySelector('.invalid');

  function update() {
    const currents = inputs.map(readCurrent);
    const factor = Math.sqrt(3) * Number(selected('voltage'));
    const nominal = Number(selected('power')) * 1000 / factor;
    const mean = currents.reduce((sum, value) => sum + value, 0) / 3;
    const apparent = factor * mean / 1000;
    const loads = currents.map(value => value / nominal * 100);
    const average = mean / nominal * 100;
    const peak = Math.max(...loads);
    const limit = thermalLimits[selected('area')];

    error.hidden = [apparent, average, peak].every(Number.isFinite);
    if (!error.hidden) {
      readings.replaceChildren();
      return;
    }

    const status = value => value <= 100 ? 'normal' : value <= limit ? 'warning' : 'exceeded';
    const message = {
      normal: 'Correntes dentro do valor nominal',
      warning: 'Acima do nominal, dentro do limite térmico de referência',
      exceeded: 'Acima do limite térmico de referência'
    };
    const scale = Math.max(limit, peak);
    const width = value => value / scale * 100 + '%';
    const percent = value => `<strong class="${status(value)}">${format.format(value)}%</strong>`;
    readings.innerHTML = `
      <div class="totals">
        <div>Corrente nominal<strong>${format.format(nominal)} A</strong></div>
        <div>Potência aparente estimada<strong>${format.format(apparent)} kVA</strong></div>
        <div>Carregamento médio${percent(average)}</div>
        <div>Maior carregamento por fase${percent(peak)}</div>
      </div>
      <div class="thresholds ${scale > 160 ? 'compact' : ''}">
        <span style="left:${width(100)}">100%</span>
        <span style="left:${width(limit)}">${limit}%</span>
      </div>
      ${loads.map((value, index) => `
        <div class="phase">Fase ${phases[index]} ${percent(value)}</div>
        <div class="track">
          <div class="${status(value)}" style="width:${width(value)}"></div>
          <i style="left:${width(100)}"></i><i style="left:${width(limit)}"></i>
        </div>`).join('')}
      <p class="classification ${status(peak)}">${message[status(peak)]}</p>`;
  }

  section.addEventListener('input', update);
  update();
}
