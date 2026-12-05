import {useLocale} from '../Locale/LocaleHooks.js'

import styles from '../Modal/Templates/ModalTasksVisualizer/ModalTasksVisualizer.module.scss'

// Finished build that is not an error: created ('' check) or cancelled ('' ban)
function TaskFinished({task, status}) {
  const {getLocale} = useLocale()
  return <li className={styles.waitingTaskContainer}>
    <div className={styles.taskTextes}>
      <h2 className={styles.taskTitle}>{getLocale(task) + '‎'}</h2>
      <p className={styles.taskDescription}>{getLocale(status === 'done' ? 'build-queue-done' : 'build-queue-cancelled')}</p>
    </div>
    <div className={styles.taskIcon}>{status === 'done' ? '' : ''}</div>
  </li>
}

export default TaskFinished
