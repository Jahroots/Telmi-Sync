import {useLocale} from '../../Components/Locale/LocaleHooks.js'
import {useTaskQueue} from '../../Components/TaskQueue/TaskQueueHooks.js'
import ButtonIconTextGeneric from '../../Components/Buttons/IconsTexts/ButtonIconTextGeneric.js'

import styles from './TopBar.module.scss'

// Shown while tasks run or when there are results to look at; opens the task panel.
function ButtonTaskQueue() {
  const
    {getLocale} = useLocale(),
    {build, transfer, isActive, hasResults, togglePanel} = useTaskQueue(),
    count = [build, transfer].reduce((n, q) => n + (q.running !== null ? 1 : 0) + q.waiting.length, 0)

  if (!isActive && !hasResults) {
    return null
  }

  return <ButtonIconTextGeneric text={getLocale(isActive ? 'task-queue-count' : 'task-queue', count)}
                                icon={isActive ? '' : ''}
                                className={styles.buttonUpdate}
                                rounded={true}
                                onClick={togglePanel}/>
}

export default ButtonTaskQueue
