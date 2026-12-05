import {routeDownloadFFmpeg} from './Modules/DownloadFFmpeg/Routes.js'
import ModalProvider from './Components/Modal/ModalProvider.js'
import RouterProvider from './Router/RouterProvider.js'
import LocalStoriesProvider from './Components/LocalStories/LocalStoriesProvider.js'
import LocalMusicProvider from './Components/LocalMusic/LocalMusicProvider.js'
import LocaleProvider from './Components/Locale/LocaleProvider.js'
import TelmiOSProvider from './Components/TelmiOS/TelmiOSProvider.js'
import TelmiSyncParamsProvider from './Components/TelmiSyncParams/TelmiSyncParamsProvider.js'
import TaskQueueProvider from './Components/TaskQueue/TaskQueueProvider.js'
import ErrorListener from './Components/ErrorListener/ErrorListener.js'
import AbsPassphraseListener from './Modules/Stores/AbsPassphraseListener.js'

import './App.scss'

function App() {
  return <LocaleProvider>
    <TelmiSyncParamsProvider>
      {/* around ModalProvider: dialogs opened with addModal are rendered beside its children, not inside them */}
      <TaskQueueProvider>
        <ModalProvider>
          <TelmiOSProvider>
            <LocalStoriesProvider>
              <LocalMusicProvider>
                <RouterProvider defaultRoute={routeDownloadFFmpeg}/>
              </LocalMusicProvider>
            </LocalStoriesProvider>
          </TelmiOSProvider>
          <ErrorListener/>
          <AbsPassphraseListener/>
        </ModalProvider>
      </TaskQueueProvider>
    </TelmiSyncParamsProvider>
  </LocaleProvider>
}

export default App
