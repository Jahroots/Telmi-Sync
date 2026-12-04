import {useRef, useState} from 'react'
import {useLocale} from '../../Components/Locale/LocaleHooks.js'
import {useModal} from '../../Components/Modal/ModalHooks.js'
import {useElectronListener} from '../../Components/Electron/Hooks/UseElectronEvent.js'
import ModalLayoutPadded from '../../Components/Modal/ModalLayoutPadded.js'
import ModalTitle from '../../Components/Modal/ModalTitle.js'
import ModalContent from '../../Components/Modal/ModalContent.js'
import ButtonsContainer from '../../Components/Buttons/ButtonsContainer.js'
import ButtonIconTextCheck from '../../Components/Buttons/IconsTexts/ButtonIconTextCheck.js'
import ButtonIconTextGeneric from '../../Components/Buttons/IconsTexts/ButtonIconTextGeneric.js'
import InputText from '../../Components/Form/Input/InputText.js'
import Form from '../../Components/Form/Form.js'

import styles from './Add/StoreAdd.module.scss'

const {ipcRenderer} = window.require('electron')

// Asked by the main process when the Audiobookshelf key is protected by a passphrase and a request needs it:
// once per session, never stored. `initialize` = first time, the passphrase is chosen (and confirmed).
function ModalAbsPassphrase({initialize: initialValue, onDone, onCancel}) {
  const
    {getLocale} = useLocale(),
    passphraseRef = useRef(),
    confirmRef = useRef(),
    [initialize, setInitialize] = useState(initialValue),
    [error, setError] = useState(null)

  useElectronListener(
    'abs-unlock-result',
    (result) => {
      if (result.ok) {
        return onDone()
      }
      if (result.reset) {
        setInitialize(true)
        return setError(null)
      }
      setError(getLocale(result.error))
    },
    [onDone, getLocale]
  )

  return <ModalLayoutPadded isClosable={true} onClose={onCancel}>
    <ModalTitle>{getLocale(initialize ? 'abs-passphrase-title-init' : 'abs-passphrase-title-unlock')}</ModalTitle>
    <Form>{
      (validation) => <>
        <ModalContent>
          <p>{getLocale(initialize ? 'abs-passphrase-explain-init' : 'abs-passphrase-explain-unlock')}</p>
          <InputText label={getLocale('abs-passphrase')}
                     id="abs-passphrase"
                     type="password"
                     autoComplete="off"
                     className={styles.inputMaxWidth}
                     required={true}
                     ref={passphraseRef}/>
          {
            initialize &&
            <InputText label={getLocale('abs-passphrase-confirm')}
                       id="abs-passphrase-confirm"
                       type="password"
                       autoComplete="off"
                       className={styles.inputMaxWidth}
                       required={true}
                       ref={confirmRef}/>
          }
          {error !== null && <p>{error}</p>}
        </ModalContent>
        <ButtonsContainer>
          {
            !initialize &&
            <ButtonIconTextGeneric text={getLocale('abs-passphrase-reset')}
                                   icon={''}
                                   rounded={true}
                                   onClick={() => window.confirm(getLocale('abs-passphrase-reset-confirm')) && ipcRenderer.send('abs-vault-reset')}/>
          }
          <ButtonIconTextCheck text={getLocale('abs-passphrase-ok')}
                               rounded={true}
                               onClick={() => validation(
                                 initialize ? [passphraseRef, confirmRef] : [passphraseRef],
                                 ([passphrase, confirmation]) => {
                                   if (initialize && passphrase !== confirmation) {
                                     return setError(getLocale('abs-passphrase-mismatch'))
                                   }
                                   setError(null)
                                   ipcRenderer.send('abs-unlock', passphrase)
                                 }
                               )}/>
        </ButtonsContainer>
      </>
    }</Form>
  </ModalLayoutPadded>
}

function AbsPassphraseListener() {
  const {addModal, rmModal} = useModal()

  useElectronListener(
    'abs-passphrase-request',
    ({initialize}) => addModal((key) => {
      let done = false
      const modal = <ModalAbsPassphrase key={key}
                                        initialize={initialize}
                                        onDone={() => {
                                          done = true
                                          rmModal(modal)
                                        }}
                                        onCancel={() => {
                                          !done && ipcRenderer.send('abs-unlock-cancel')
                                          rmModal(modal)
                                        }}/>
      return modal
    }),
    [addModal, rmModal]
  )

  return null
}

export default AbsPassphraseListener
