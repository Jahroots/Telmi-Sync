import {useLocale} from '../Locale/LocaleHooks.js'
import {useTaskQueue} from './TaskQueueHooks.js'
import TaskProcessing from '../Modal/Templates/ModalTasksVisualizer/TaskProcessing.js'
import TaskWaiting from '../Modal/Templates/ModalTasksVisualizer/TaskWaiting.js'
import TaskError from '../Modal/Templates/ModalTasksVisualizer/TaskError.js'
import TaskFinished from './TaskFinished.js'
import ButtonIconXMark from '../Buttons/Icons/ButtonIconXMark.js'
import ButtonIconTextGeneric from '../Buttons/IconsTexts/ButtonIconTextGeneric.js'

import styles from './TaskQueuePanel.module.scss'

// kind, section title, text of a task that went well
const sections = [
  ['build', 'task-queue-section-build', 'build-queue-done'],
  ['transfer', 'task-queue-section-transfer', 'transfer-queue-done']
]

// Not a modal: the user keeps working while packs are built and stories are sent.
function TaskQueuePanel() {
  const
    {getLocale} = useLocale(),
    queues = useTaskQueue(),
    {preparing, hasResults, isActive, closePanel, cancel, clearFinished} = queues

  return <div className={styles.panel}>
    <div className={styles.header}>
      <h2 className={styles.title}>{getLocale('task-queue')}</h2>
      <div className={styles.actions}>
        {
          hasResults &&
          <ButtonIconTextGeneric text={getLocale('task-queue-clear')}
                                 icon={''}
                                 rounded={true}
                                 onClick={clearFinished}/>
        }
        <ButtonIconXMark title={getLocale('close')} onClick={closePanel}/>
      </div>
    </div>
    {sections.map(([kind, titleKey, doneKey]) => {
      const {running, waiting, finished} = queues[kind]
      if (running === null && !waiting.length && !finished.length) {
        return null
      }
      return <section key={kind}>
        <h3 className={styles.section}>{getLocale(titleKey)}</h3>
        <ul>
          {running !== null && <TaskProcessing key={'running-' + running.id}
                                               task={running.title}
                                               message={running.message}
                                               current={running.current}
                                               total={running.total}
                                               onCancelTask={() => cancel(kind, running.id)}/>}
          {waiting.map((j) => <TaskWaiting key={'waiting-' + j.id} task={j.title} onCancelTask={() => cancel(kind, j.id)}/>)}
          {finished.map((j) => j.status === 'error' ?
            <TaskError key={'finished-' + j.id} task={j.title} message={j.message || 'error'}/> :
            <TaskFinished key={'finished-' + j.id} task={j.title} status={j.status} doneKey={doneKey}/>
          )}
        </ul>
      </section>
    })}
    {preparing && <p className={styles.empty}>{getLocale('build-queue-preparing')}</p>}
    {!preparing && !isActive && !hasResults && <p className={styles.empty}>{getLocale('task-queue-empty')}</p>}
  </div>
}

export default TaskQueuePanel
