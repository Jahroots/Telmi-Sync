import {useLocale} from '../Locale/LocaleHooks.js'

import styles from '../Modal/Templates/ModalTasksVisualizer/ModalTasksVisualizer.module.scss'

// Finished task that is not an error: done ('' check, text given by doneKey) or cancelled ('' ban)
function TaskFinished({task, status, doneKey}) {
  const {getLocale} = useLocale()
  return <li className={styles.waitingTaskContainer}>
    <div className={styles.taskTextes}>
      <h2 className={styles.taskTitle}>{getLocale(task) + '‎'}</h2>
      <p className={styles.taskDescription}>{getLocale(status === 'done' ? doneKey : 'task-queue-cancelled')}</p>
    </div>
    <div className={styles.taskIcon}>{status === 'done' ? '' : ''}</div>
  </li>
}

export default TaskFinished
