import { useState } from 'react'

// On/off switch whose knob squashes as it travels, like it has weight.
// Still a real checkbox underneath (role="switch"), so keyboard and screen
// readers behave exactly as they did with the plain checkbox.
//
// The squash only plays after the first interaction — otherwise every switch
// on the page would wobble on load.
export default function ToggleSwitch({ checked, onChange, children, disabled = false, className = '' }) {
  const [touched, setTouched] = useState(false)
  return (
    <label className={`toggle-switch${touched ? ' is-touched' : ''}${className ? ` ${className}` : ''}`}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => { setTouched(true); onChange(e.target.checked) }}
      />
      <span className="toggle-track" aria-hidden="true">
        <span className="toggle-knob" />
      </span>
      <span className="toggle-label">{children}</span>
    </label>
  )
}
