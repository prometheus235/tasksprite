// The desktop webview does not support window.confirm/prompt/alert on every system, so TaskSprite draws its own.
function open(message: string, options: { cancel?: boolean; input?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'app-dialog'
    const form = document.createElement('form')
    form.method = 'dialog'
    const text = document.createElement('p')
    text.textContent = message
    form.append(text)
    let input: HTMLInputElement | undefined
    if (options.input !== undefined) {
      input = document.createElement('input')
      input.value = options.input
      input.setAttribute('aria-label', message)
      form.append(input)
    }
    const actions = document.createElement('div')
    const button = (label: string, value: string, style: string) => {
      const element = document.createElement('button')
      element.value = value
      element.textContent = label
      element.className = `button ${style}`
      return element
    }
    const ok = button('OK', 'ok', 'primary')
    actions.append(ok)
    if (options.cancel) {
      const cancel = button('Cancel', 'cancel', 'secondary')
      cancel.type = 'button'
      cancel.onclick = () => dialog.close('cancel')
      actions.prepend(cancel)
    }
    form.append(actions)
    dialog.append(form)
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue === 'ok' ? input?.value ?? '' : null)
    })
    document.body.append(dialog)
    dialog.showModal()
  })
}

export const ask = async (message: string) => await open(message, { cancel: true }) !== null
export const askText = (message: string, value = '') => open(message, { cancel: true, input: value })
export const tell = async (message: string) => { await open(message, {}) }
