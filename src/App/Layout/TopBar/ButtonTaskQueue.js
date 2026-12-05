import {useLocale} from '../../Components/Locale/LocaleHooks.js'
import {useTaskQueue} from '../../Components/TaskQueue/TaskQueueHooks.js'
import ButtonIconTextGeneric from '../../Components/Buttons/IconsTexts/ButtonIconTextGeneric.js'

import styles from './TopBar.module.scss'

// Shown while packs are being built or when there are results to look at; opens the queue panel.
function ButtonTaskQueue() {
  const
    {getLocale} = useLocale(),
    {queue, isActive, togglePanel} = useTaskQueue(),
    count = (queue.running !== null ? 1 : 0) + queue.waiting.length

  if (!isActive && !queue.finished.length) {
    return null
  }

  return <ButtonIconTextGeneric text={getLocale(isActive ? 'build-queue-count' : 'build-queue', count)}
                                icon={isActive ? '' : ''}
                                className={styles.buttonUpdate}
                                rounded={true}
                                onClick={togglePanel}/>
}

export default ButtonTaskQueue
