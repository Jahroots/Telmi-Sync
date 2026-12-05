import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useLocale} from '../../../Components/Locale/LocaleHooks.js'
import {useElectronListener} from '../../../Components/Electron/Hooks/UseElectronEvent.js'
import {useTaskQueue} from '../../../Components/TaskQueue/TaskQueueHooks.js'
import ModalLayoutPadded from '../../../Components/Modal/ModalLayoutPadded.js'
import ModalTitle from '../../../Components/Modal/ModalTitle.js'
import ModalContent from '../../../Components/Modal/ModalContent.js'
import ButtonsContainer from '../../../Components/Buttons/ButtonsContainer.js'
import ButtonIconTextCheck from '../../../Components/Buttons/IconsTexts/ButtonIconTextCheck.js'
import ButtonIconTextCloud from '../../../Components/Buttons/IconsTexts/ButtonIconTextCloud.js'
import ButtonIconTextDownload from '../../../Components/Buttons/IconsTexts/ButtonIconTextDownload.js'
import ButtonIconTextGeneric from '../../../Components/Buttons/IconsTexts/ButtonIconTextGeneric.js'
import InputText from '../../../Components/Form/Input/InputText.js'
import InputSelect from '../../../Components/Form/Input/InputSelect.js'
import Form from '../../../Components/Form/Form.js'

import styles from './StoreAdd.module.scss'

// Only the server URL is remembered here. The API key lives in the main process vault (encrypted),
// it is typed once and never comes back to this window.
const
  {ipcRenderer} = window.require('electron'),
  storageKey = 'telmi-sync-abs-url',
  normalizeUrl = (url) => (/^https?:\/\//i.test(url.trim()) ? url.trim() : 'http://' + url.trim()).replace(/\/+$/, '')

// Earlier versions kept URL + API key in clear under 'telmi-sync-abs': keep the URL, drop the key.
try {
  const legacy = window.localStorage.getItem('telmi-sync-abs')
  if (legacy !== null) {
    window.localStorage.removeItem('telmi-sync-abs')
    const {baseUrl} = JSON.parse(legacy)
    baseUrl && !window.localStorage.getItem(storageKey) && window.localStorage.setItem(storageKey, baseUrl)
  }
} catch (ignored) {
  // unreadable legacy value: already removed
}

// telmiOS: the detected Miyoo (or null), given by the opener: a dialog cannot read the TelmiOS provider
function ModalStoreAbsAdd({telmiOS, onValidate, onClose}) {
  const
    {getLocale} = useLocale(),
    {enqueueAbs} = useTaskQueue(),
    savedUrl = useMemo(() => window.localStorage.getItem(storageKey) || '', []),
    urlRef = useRef(),
    tokenRef = useRef(),
    connRef = useRef(null),
    [status, setStatus] = useState({hasToken: false, mode: 'keychain'}),
    [libraries, setLibraries] = useState([]),
    [items, setItems] = useState([]),
    [filter, setFilter] = useState(''),
    [selected, setSelected] = useState([]),
    [sendToMiyoo, setSendToMiyoo] = useState(false),
    [error, setError] = useState(null),

    askStatus = useCallback(
      () => ipcRenderer.send('abs-status-get', urlRef.current && urlRef.current.value.trim() !== '' ? normalizeUrl(urlRef.current.value) : ''),
      []
    ),
    loadItems = useCallback(
      (libraryId) => {
        setItems([])
        setSelected([])
        ipcRenderer.send('abs-items-get', {baseUrl: connRef.current.baseUrl, libraryId})
      },
      []
    ),
    showError = useCallback(
      (e) => setError(e.startsWith('abs-') ? getLocale(e) : e),
      [getLocale]
    )

  useEffect(() => {
    askStatus()
  }, [askStatus])

  useElectronListener('abs-status-data', (s) => setStatus(s), [])
  useElectronListener(
    'abs-libraries-data',
    ({data, error}) => {
      if (error) {
        return showError(error)
      }
      setError(null)
      setLibraries(data)
      data.length && loadItems(data[0].id)
    },
    [loadItems, showError]
  )
  useElectronListener(
    'abs-items-data',
    ({data, error}) => error ? showError(error) : setItems(data),
    [showError]
  )

  const
    filterWords = filter.toLowerCase().split(' ').filter((w) => w !== ''),
    itemsShown = items.filter((i) => filterWords.every((w) => (i.title + ' ' + i.author).toLowerCase().includes(w)))

  return <ModalLayoutPadded isClosable={true} onClose={onClose}>
    <ModalTitle>{getLocale('store-add-abs')} :</ModalTitle>
    <Form>{
      (validation) => <>
        <ModalContent>
          <InputText label={getLocale('abs-url')}
                     id="abs-url"
                     className={styles.inputMaxWidth}
                     required={true}
                     defaultValue={savedUrl}
                     onBlur={askStatus}
                     ref={urlRef}/>
          <InputText label={getLocale('abs-token')}
                     id="abs-token"
                     type="password"
                     autoComplete="off"
                     className={styles.inputMaxWidth}
                     required={false}
                     placeholder={status.hasToken ? getLocale('abs-token-saved') : ''}
                     ref={tokenRef}/>
          {status.mode === 'passphrase' && <p>{getLocale('abs-vault-passphrase')}</p>}
          <ButtonsContainer>
            <ButtonIconTextCloud text={getLocale('abs-connect')}
                                 rounded={true}
                                 onClick={() => validation(
                                   [urlRef, tokenRef],
                                   ([url, token]) => {
                                     connRef.current = {baseUrl: normalizeUrl(url)}
                                     window.localStorage.setItem(storageKey, connRef.current.baseUrl)
                                     setError(null)
                                     setLibraries([])
                                     setItems([])
                                     ipcRenderer.send('abs-connect', {...connRef.current, token: token.trim()})
                                     tokenRef.current.value = ''
                                   }
                                 )}/>
            {
              status.hasToken &&
              <ButtonIconTextGeneric text={getLocale('abs-token-forget')}
                                     icon={''}
                                     rounded={true}
                                     onClick={() => ipcRenderer.send('abs-forget', normalizeUrl(urlRef.current.value))}/>
            }
          </ButtonsContainer>
          {error !== null && <p>{error}</p>}
          {
            libraries.length > 0 &&
            <InputSelect label={getLocale('abs-library')}
                         id="abs-library"
                         className={styles.inputMaxWidth}
                         options={libraries.map((l) => ({value: l.id, text: l.name}))}
                         onChange={loadItems}/>
          }
          {
            items.length > 0 &&
            <>
              <InputText label={getLocale('abs-filter')}
                         id="abs-filter"
                         className={styles.inputMaxWidth}
                         value={filter}
                         onChange={(e) => setFilter(e.target.value)}/>
              <label className={styles.absItem}>
                <input type="checkbox"
                       disabled={!telmiOS}
                       checked={sendToMiyoo && !!telmiOS}
                       onChange={() => setSendToMiyoo((v) => !v)}/>
                {' '}{getLocale('abs-send-to-miyoo')}{!telmiOS && ' ' + getLocale('abs-send-to-miyoo-none')}
              </label>
              <div className={styles.absList}>{
                itemsShown.map((i) => <label key={i.id} className={styles.absItem}>
                  <input type="checkbox"
                         checked={selected.includes(i.id)}
                         onChange={() => setSelected((s) => s.includes(i.id) ? s.filter((v) => v !== i.id) : [...s, i.id])}/>
                  {' '}{i.title}{i.author !== '' && ' — ' + i.author}
                </label>)
              }</div>
            </>
          }
        </ModalContent>
        <ButtonsContainer>
          {
            selected.length > 0 &&
            <ButtonIconTextDownload text={getLocale('abs-build-selected', selected.length)}
                                    rounded={true}
                                    onClick={() => {
                                      enqueueAbs(connRef.current.baseUrl, selected, sendToMiyoo && telmiOS ? telmiOS : null)
                                      onClose()
                                    }}/>
          }
          {
            selected.length > 0 &&
            <ButtonIconTextCheck text={getLocale('abs-add-selected', selected.length)}
                                 rounded={true}
                                 onClick={() => {
                                   const {baseUrl} = connRef.current
                                   items.filter((i) => selected.includes(i.id)).forEach((i) => onValidate({
                                     name: i.title,
                                     url: 'abs://' + baseUrl.replace(/^https?:\/\//i, '') + '/' + i.id,
                                     deletable: true,
                                     abs: {baseUrl, itemId: i.id}
                                   }))
                                   onClose()
                                 }}/>
          }
        </ButtonsContainer>
      </>
    }</Form>
  </ModalLayoutPadded>
}

export default ModalStoreAbsAdd
