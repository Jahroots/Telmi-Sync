import {useCallback, useMemo, useRef, useState} from 'react'
import {useLocale} from '../../../Components/Locale/LocaleHooks.js'
import {useElectronListener} from '../../../Components/Electron/Hooks/UseElectronEvent.js'
import ModalLayoutPadded from '../../../Components/Modal/ModalLayoutPadded.js'
import ModalTitle from '../../../Components/Modal/ModalTitle.js'
import ModalContent from '../../../Components/Modal/ModalContent.js'
import ButtonsContainer from '../../../Components/Buttons/ButtonsContainer.js'
import ButtonIconTextCheck from '../../../Components/Buttons/IconsTexts/ButtonIconTextCheck.js'
import ButtonIconTextCloud from '../../../Components/Buttons/IconsTexts/ButtonIconTextCloud.js'
import InputText from '../../../Components/Form/Input/InputText.js'
import InputSelect from '../../../Components/Form/Input/InputSelect.js'
import Form from '../../../Components/Form/Form.js'

import styles from './StoreAdd.module.scss'

const
  {ipcRenderer} = window.require('electron'),
  storageKey = 'telmi-sync-abs',
  normalizeUrl = (url) => (/^https?:\/\//i.test(url.trim()) ? url.trim() : 'http://' + url.trim()).replace(/\/+$/, '')

function ModalStoreAbsAdd({onValidate, onClose}) {
  const
    {getLocale} = useLocale(),
    saved = useMemo(() => JSON.parse(window.localStorage.getItem(storageKey) || '{}'), []),
    urlRef = useRef(),
    tokenRef = useRef(),
    connRef = useRef(null),
    [libraries, setLibraries] = useState([]),
    [items, setItems] = useState([]),
    [filter, setFilter] = useState(''),
    [selected, setSelected] = useState([]),
    [error, setError] = useState(null),

    loadItems = useCallback(
      (libraryId) => {
        setItems([])
        setSelected([])
        ipcRenderer.send('abs-items-get', {...connRef.current, libraryId})
      },
      []
    )

  useElectronListener(
    'abs-libraries-data',
    ({data, error}) => {
      if (error) {
        return setError(error)
      }
      setError(null)
      setLibraries(data)
      data.length && loadItems(data[0].id)
    },
    [loadItems]
  )
  useElectronListener(
    'abs-items-data',
    ({data, error}) => error ? setError(error) : setItems(data),
    []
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
                     defaultValue={saved.baseUrl || ''}
                     ref={urlRef}/>
          <InputText label={getLocale('abs-token')}
                     id="abs-token"
                     type="password"
                     className={styles.inputMaxWidth}
                     required={true}
                     defaultValue={saved.token || ''}
                     ref={tokenRef}/>
          <ButtonsContainer>
            <ButtonIconTextCloud text={getLocale('abs-connect')}
                                 rounded={true}
                                 onClick={() => validation(
                                   [urlRef, tokenRef],
                                   ([url, token]) => {
                                     connRef.current = {baseUrl: normalizeUrl(url), token: token.trim()}
                                     window.localStorage.setItem(storageKey, JSON.stringify(connRef.current))
                                     setError(null)
                                     setLibraries([])
                                     setItems([])
                                     ipcRenderer.send('abs-libraries-get', connRef.current)
                                   }
                                 )}/>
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
            <ButtonIconTextCheck text={getLocale('abs-add-selected', selected.length)}
                                 rounded={true}
                                 onClick={() => {
                                   const {baseUrl, token} = connRef.current
                                   items.filter((i) => selected.includes(i.id)).forEach((i) => onValidate({
                                     name: i.title,
                                     url: 'abs://' + baseUrl.replace(/^https?:\/\//i, '') + '/' + i.id,
                                     deletable: true,
                                     abs: {baseUrl, token, itemId: i.id}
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
