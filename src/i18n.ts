const pairs={
 participant:['Participant','Участник'],replyText:['Reply','Ответ'],roomPrompt:['Prompt preview','Что видит модель'],
 systemCast:['System & cast','Система и участники'],roomHistory:['Room history','История комнаты'],
 rooms:['Rooms','Комнаты'],mainHall:['Main hall','Общий зал'],addRoom:['Add room','Новая комната'],editRoom:['Edit room','Редактировать комнату'],
 roomName:['Room name','Название комнаты'],atmosphere:['Atmosphere / description','Атмосфера / описание'],
 createRoom:['Create room','Создать комнату'],occupants:['Occupants','Участники'],dormant:['Dormant','В покое'],
 kitchen:['Kitchen','Кухня'],courtyard:['Courtyard','Двор'],study:['Study','Кабинет'],
 roomNameHint:['The moonlit observatory','Лунная обсерватория'],
 atmosphereHint:['Rain taps the glass dome. The brass telescope points to a star that was never there before…','Дождь стучит по стеклянному куполу. Медный телескоп направлен на звезду, которой вчера ещё не было…'],
 roomLimit:['This lobby has reached its limit of 12 rooms.','В лобби уже 12 комнат.'],
 removeRoom:['Delete room','Удалить комнату'],roomWarning:['The room history will be erased and everyone inside will return to the main room.','История комнаты будет удалена, а все её участники вернутся в основную комнату.'],
 moveAI:['Move AI','Переместить ИИ'],moveSeat:['Move participant','Переместить участника'],
 resumed:['Scene resumed','Сцена возобновлена'],entered:['{name} entered','В комнате снова {name}'],
 dice:['Dice','Кости'],roll:['Roll','Бросить'],check:['Check','Проверка'],rollLabel:['Custom check','Своя проверка'],modifier:['Modifier','Модификатор'],
 success:['Success','Успех'],luck:['Luck','Удача'],perception:['Perception','Внимание'],persuasion:['Persuasion','Убеждение'],
 criticalSuccess:['Critical success','Критический успех'],criticalFail:['Critical fail','Критический провал'],
 shareProfile:['Everyone in this lobby can see the full persona, including notes.','Образ целиком, включая заметки, виден всем участникам лобби.'],
 deepLore:['Character details','Подробности образа'],minP:['Min P','Min P'],
 samplingPreset:['Sampling preset','Пресет генерации'],newSampling:['New preset','Новый пресет'],editSampling:['Edit preset','Изменить пресет'],
 newGuestPersona:['New persona','Новый образ'],presetInstructions:['System instructions','Системные указания'],
 editPersona:['Edit persona','Редактировать образ'],fillPersona:['Fill from Persona','Заполнить из образа'],
 providerStatus:['Provider status','Доступность провайдеров'],
 editLobby:['Edit lobby','Настроить лобби'],editGroup:['Edit Group Lobby','Настроить групповое лобби'],forgeAction:['Forge lobby ✦','Создать лобби ✦'],
 coverImage:['Cover image','Обложка лобби'],addCover:['Upload cover','Загрузить обложку'],smallLobby:['The current cast needs more seats.','Для всех участников нужно больше мест.'],
 optField:['(optional)','(необязательно)'],joinGroup:['Join a Group Lobby','Войти в групповое лобби'],welcome:['Choose your story','Выберите историю'],
 soloRP:['Solo 1-on-1 RP','Игра один на один'],soloIntro:['Choose a character for a private scene on this device.','Выберите персонажа для личной сцены на этом устройстве.'],
 playSolo:['Start solo RP ✦','Начать игру ✦'],newSolo:['New solo chat','Новый диалог'],goGroup:['Switch to Group Lobby','Перейти к лобби'],
 resumeSolo:['Resume scene','Продолжить сцену'],noGuestModels:['No models available. Ask the host to configure a provider.','Нет доступных моделей. Попросите ведущего настроить провайдера.'],
 soloDisabled:['Guest solo play is disabled.','Игра один на один для гостей отключена.'],
 sharing:['Studio & Sharing','Студия и доступ'],guestAccess:['Allow guest 1-on-1 solo RP','Разрешить гостям игру один на один'],
 sharingHint:['Guests use your providers and may incur charges.','Гости используют ваши модели. Возможны расходы.'],
 ownerLan:['Private owner LAN link','Личная ссылка владельца в локальной сети'],lanHint:['Start with --lan to pair another device.','Для подключения другого устройства запустите сервер с --lan.'],
 personalLink:['Grants full studio access. Keep private.','Даёт полный доступ к студии. Храните в тайне.'],
 soloLocal:['Saved in this browser','Сохранено в этом браузере'],storageIssue:['Could not save this scene locally.','Не удалось сохранить сцену в браузере.'],
 lobbies:['Lobbies','Лобби'],newLobby:['New group lobby','Групповое лобби'],forgeLobby:['Forge a Group Lobby','Создать групповое лобби'],
 groupTitle:['Lobby title','Название лобби'],premise:['Opening scenario','Завязка истории'],seats:['Seats','Места'],
 hostPersona:['Host persona','Образ ведущего'],customName:['Custom identity','Свой образ'],groupCast:['Scene cast','Участники сцены'],
 addAI:['Add character','Добавить персонажа'],sceneNote:['Director note','Роль в сцене'],director:['Turn director','Порядок ходов'],
 manual:['Manual','Вручную'],queue:['Queue','Очередь'],autoCue:['Reply after each human turn','Ответ после каждой реплики игрока'],
 ownerHint:['To open your studio, use the private link in the server terminal.','Для входа в студию откройте личную ссылку из терминала сервера.'],
 invitation:['Invitation','Приглашение'],joinCode:['Join by code','Войти по коду'],enterLobby:['Enter chronicle ✦','Войти в хронику ✦'],
 inviteCopy:['Copy invite link','Скопировать приглашение'],host:['Host','Ведущий'],guest:['Guest','Гость'],ai:['AI','ИИ'],
 speak:['Speak ✦','Ход ✦'],enqueue:['Queue ✦','В очередь ✦'],freeSeat:['Open seat','Свободное место'],
 groupStory:['Group chronicle','Групповая хроника'],groupIntro:['Bring friends and characters together in a shared scene.','Соберите друзей и персонажей в общей сцене.'],
 lockLobby:['Lock lobby','Закрыть вход'],unlockLobby:['Unlock lobby','Открыть вход'],kick:['Remove guest','Исключить гостя'],
 newCode:['Regenerate code','Сменить код'],archiveLobby:['Archive lobby','Архивировать лобби'],leaveLobby:['Leave lobby','Выйти из лобби'],
 lockedLobby:['This lobby is locked.','Вход в лобби закрыт.'],closedLobby:['This chronicle is archived.','Хроника в архиве.'],
 missingLobby:['Check your invitation code.','Проверьте код приглашения.'],fullLobby:['All seats are taken.','Все места заняты.'],
 takenName:['Choose a different name.','Это имя уже занято.'],typingNow:['is typing…','печатает…'],lostConnection:['Reconnecting…','Восстанавливаем связь…'],
 chooseAvatar:['Choose avatar','Аватар'],accessEnded:['You have left this lobby.','Вы покинули лобби.'],online:['Online','В сети'],offline:['Offline','Не в сети'],
 archiveWarning:['The scene will become read-only. You can restore it anytime from Archived.','Сцена будет доступна только для чтения. Её можно в любой момент восстановить из архива.'],
 restoreLobby:['Restore lobby','Восстановить из архива'],deleteLobby:['Delete lobby','Удалить лобби'],eraseLobby:['Delete lobby permanently','Удалить лобби навсегда'],
 lobbyWarning:['This permanently deletes the lobby, its messages and attachments for everyone. This cannot be undone.','Лобби, сообщения и вложения будут удалены навсегда у всех участников. Отменить это действие нельзя.'],
 soloWarning:['This permanently deletes the scene and its attachments from this browser.','Сцена и её вложения будут навсегда удалены из этого браузера.'],
 kickWarning:['This guest will be disconnected and their seat released.','Гость будет отключён, а его место освободится.'],
 rotateWarning:['The current invitation will stop working. People already in the room can stay.','Старое приглашение перестанет действовать. Участники останутся в лобби.'],
 notConfigured:['Not configured by host','Не настроено ведущим'],messageCount:['Messages','Сообщения'],
 attachmentLimit:['Choose up to four PNG, JPEG, GIF or WebP images, up to 8 MB each.','Выберите до четырёх изображений PNG, JPEG, GIF или WebP до 8 МБ каждое.'],
 inviteHint:['Share the invite link to fill the empty seats.','Пригласите друзей по ссылке.'],
 lobbyModels:['Refresh models in Settings first.','Сначала обновите модели в настройках.'],
 noHelper:['Install a local model with native thinking to use two-pass mode.','Для двухэтапного режима установите локальную модель с поддержкой размышлений.'],
 localEmpty:['No local Ollama models installed. Pull one in Settings.','Нет локальных моделей Ollama. Загрузите модель в настройках.'],
 localMissing:['This model is no longer installed. Choose another model.','Эта модель больше не установлена. Выберите другую.'],
 openOllama:['Ollama settings','Настройки Ollama'],twoPass:['Two-pass','Два этапа'],retry:['Retry','Повторить'],
 editTurn:['Edit message','Редактировать сообщение'],deleteTurn:['Delete message','Удалить сообщение'],
 messageWarning:['This removes the message and all its variants. Later messages stay in the chronicle.','Сообщение и все его варианты будут удалены. Следующие сообщения останутся в хронике.'],
 regenWarning:['Regenerating replaces all replies after this message.','При повторной генерации все сообщения после этого будут заменены.'],
 charCount:['characters','симв.'],speaker:['Character','Персонаж'],eraseChat:['Delete chronicle','Удалить хронику'],
 eraseWarning:['This chronicle and every message in it will be permanently erased. This cannot be undone.','Хроника и все её сообщения будут удалены навсегда. Отменить это действие нельзя.'],
 manageChat:['Manage chronicle','Управление хроникой'],activeChat:['Active','Активна'],archiveHint:['Archived chronicles are kept in your library.','Архивные хроники сохраняются в библиотеке.'],
 emptyChronicles:['Your first chronicle','Ваша первая хроника'],emptyIntro:['Choose a character and an opening scene to begin.','Выберите персонажа и первую сцену, чтобы начать.'],
 emptyArchive:['No archived chronicles','В архиве пока нет хроник'],emptyActive:['No active chronicles','Нет активных хроник'],
 ollamaOffline:['Cannot reach Ollama. Start Ollama and try again.','Нет связи с Ollama. Запустите Ollama и повторите попытку.'],
 pullBusy:['Another download is in progress.','Уже идёт другая загрузка.'],
 willPull:['Will pull:','Будет загружено:'],pulling:['Pulling:','Загружается:'],
 ggufRequired:['Ollama needs a .gguf model file in this Hugging Face repository. Look for a -GGUF version of the model.','Для Ollama в репозитории Hugging Face нужен файл модели .gguf. Найдите версию модели с пометкой -GGUF.'],
 reasoningHidden:['Model enforces reasoning — thoughts hidden','Модель всегда размышляет — ход мыслей скрыт'],
 defaultShort:['default','по умолч.'],baseTheme:['Default','Базовая'],opening:['Opening','Начало'],
 personaPreview:['Live preview','Предпросмотр'],personaTokens:['Estimated persona tokens','Оценка токенов образа'],
 promptExcerpt:['Prompt excerpt','Фрагмент промпта'],emptyExcerpt:['Add a detail to preview your persona here.','Добавьте детали образа для предпросмотра.'],
 hintName:['Seren Vale','Серен Вейл'],hintTagline:['The last astronomer of a drowned court','Последний астроном затонувшего двора'],
 hintDescription:['What would a stranger notice first?','Что сразу заметит незнакомец?'],
 hintBackstory:['What happened the night the stars went out?','Что случилось в ту ночь, когда погасли звёзды?'],
 hintPersonality:['Patient with strangers, wary of old friends.','Терпелива с незнакомцами, настороженна со старыми друзьями.'],
 hintBehavior:['Turns a brass key before telling a lie.','Прежде чем солгать, поворачивает латунный ключ.'],
 hintSpeech:['Speaks softly and never uses names.','Говорит тихо и никого не называет по имени.'],
 hintLikes:['Old maps, the smell of rain','Старые карты, запах дождя'],hintDislikes:['Locked doors, still water','Запертые двери, стоячая вода'],
 hintScenario:['The tide reaches the observatory steps at midnight.','В полночь прилив достигает ступеней обсерватории.'],
 hintGreeting:['A clock strikes thirteen. Who speaks first?','Часы бьют тринадцать. Кто заговорит первым?'],
 hintAlternate:['Open the scene in a different place or time.','Начните сцену в другом месте или времени.'],
 hintExample:['{{user}}: Is it safe?\n{{char}}: Only until sunrise.','{{user}}: Здесь безопасно?\n{{char}}: Только до рассвета.'],
 hintSystem:['Write in the present tense. Let the reader choose their actions.','Пишите в настоящем времени. Оставьте выбор действий за читателем.'],
 hintHistory:['Keep the identity of the thief secret until dawn.','До рассвета не раскрывайте личность вора.'],

 chronicles:['Chronicles','Хроники'],characters:['Characters','Персонажи'],personas:['Personas','Образы'],settings:['Settings','Настройки'],search:['Search chronicles','Поиск хроник'],all:['All','Все'],active:['Active','Активные'],archived:['Archived','В архиве'],newChat:['New chronicle','Новая хроника'],archive:['Archive','В архив'],restore:['Restore','Восстановить'],rename:['Rename','Переименовать'],empty:['Nothing here yet','Здесь пока пусто'],noMatches:['No matches','Ничего не найдено'],library:['Library','Библиотека'],navigation:['Navigation','Навигация'],language:['Language','Язык'],theme:['Theme','Палитра'],theme_obsidian:['Obsidian Sanctum','Обсидиановое святилище'],theme_grimoire:['Gilded Grimoire','Позолоченный гримуар'],theme_moss:['Midnight Moss','Полуночный мох'],theme_velvet:['Crimson Velvet','Алый бархат'],theme_abyssal:['Abyssal Ink','Чернила бездны'],ambience:['Ambience','Атмосфера'],embers:['Embers','Искры'],constellation:['Constellation','Созвездие'],nebula:['Nebula','Туманность'],still:['Still','Покой'],inspector:['Inspector','Инспектор'],preview:['Prompt preview','Просмотр запроса'],what:['What the model sees','Что видит модель'],close:['Close','Закрыть'],thinking:['Thinking','Размышление'],vision:['Vision','Зрение'],veil:['Thinking veil','Ход мыслей'],edit:['Edit','Изменить'],copy:['Copy','Копировать'],copied:['Copied','Скопировано'],regenerate:['Regenerate','Повторить'],remove:['Delete','Удалить'],confirm:['Delete permanently?','Удалить навсегда?'],cascade:['This also deletes this character’s chronicles.','Все хроники этого персонажа тоже будут удалены.'],save:['Save','Сохранить'],saveAndRegen:['Save & regenerate','Сохранить и перегенерировать'],cancel:['Cancel','Отмена'],next:['Next','Далее'],previous:['Previous','Назад'],send:['Send','Отправить'],stop:['Stop','Остановить'],write:['Write your reply…','Напишите ответ…'],attach:['Attach image','Прикрепить изображение'],you:['You','Вы'],newLine:['new line','новая строка'],context:['Context window','Окно контекста'],system:['System & character','Система и персонаж'],history:['History','История'],reserve:['Thinking & output','Мысли и ответ'],available:['Available','Свободно'],dropped:['Excluded turns','Пропущено реплик'],tokens:['tokens','токенов'],measured:['Last prompt','Последний запрос'],estimated:['Estimated','Оценка'],override:['Override','Вручную'],registry:['Registry','Справочник'],sourceRegistry:['Context limit from built-in model registry','Лимит контекста из встроенного справочника моделей'],sourceOverride:['Custom context limit set in Model overrides','Пользовательский лимит из настроек моделей'],sourceEstimated:['Fallback estimate — refresh models to fetch exact limit','Ориентировочное значение — обновите список моделей'],sourceOllama:['Context limit queried from local Ollama (/api/show)','Лимит контекста получен от локальной Ollama (/api/show)'],sourceApi:['Context limit reported by provider API','Лимит контекста получен от API провайдера'],mode:['Thinking mode','Режим размышления'],auto:['Auto','Авто'],minimal:['Minimal','Минимум'],off:['Off','Выкл.'],on:['On','Вкл.'],low:['Low','Низкий'],medium:['Medium','Средний'],high:['High','Высокий'],xhigh:['Very high','Очень высокий'],max:['Max','Максимум'],budget:['Budget','Бюджет'],shortMinimal:['Min','Мин.'],shortLow:['Low','Низк.'],shortMedium:['Med','Сред.'],shortHigh:['High','Выс.'],shortXhigh:['XHigh','Оч. выс.'],shortMax:['Max','Макс.'],noThinking:['No native thinking','Без встроенных размышлений'],stepped:['Two-pass thinking','Двухэтапное размышление'],configureStepped:['Configure helper model','Настроить модель'],configuration:['Generation','Генерация'],provider:['Provider','Провайдер'],model:['Model','Модель'],curatedModels:['Curated models to pull','Популярные модели для загрузки'],persona:['Persona','Образ'],none:['No persona','Без образа'],noneShort:['None','Нет'],default:['Default','По умолчанию'],preset:['Preset','Пресет'],contextBudget:['Context budget','Лимит контекста'],temperature:['Temperature','Температура'],maxTokens:['Max tokens','Лимит ответа'],select:['Choose…','Выберите…'],find:['Search…','Поиск…'],codex:['Character codex','Кодекс персонажей'],create:['Create','Создать'],import:['Import card','Импорт карты'],export:['Export','Экспорт'],original:['Original','Исходная'],name:['Name','Имя'],epithet:['Title / epithet','Титул / роль'],pronouns:['Pronouns','Местоимения'],appearance:['Appearance','Внешность'],speechStyle:['Voice & speech style','Речь и манеры'],backstory:['Backstory & lore','Предыстория и лор'],notes:['Notes, goals & secrets','Заметки, цели и секреты'],setAsDefault:['Set as default persona','Сделать образом по умолчанию'],personaEditor:['Persona studio','Редактор образа'],characterStudio:['Character studio','Мастерская персонажа'],livePreview:['Live card preview','Предпросмотр карты'],tabIdentity:['Identity','Личность'],tabPsyche:['Psyche & voice','Характер и речь'],tabWorld:['World & openings','Сцена и старт'],tabPrompt:['Prompt & rules','Промпт'],tagline:['Tagline','Подзаголовок'],tags:['Tags','Теги'],addTag:['Add tag…','Добавить тег…'],likes:['Likes','Нравится'],dislikes:['Dislikes','Не нравится'],estimatedTokens:['Estimated character tokens','Оценка токенов персонажа'],description:['Description','Описание'],personality:['Personality','Характер'],behavior:['Behavior','Поведение'],scenario:['Scenario','Сценарий'],mes_example:['Example dialogue','Пример диалога'],first_mes:['Greeting','Приветствие'],alternate_greetings:['Alternate greetings','Другие приветствия'],system_prompt:['System extras','Системные указания'],post_history_instructions:['Post-history instructions','Инструкции после истории'],portrait:['Upload portrait','Загрузить портрет'],add:['Add','Добавить'],forgeChronicle:['Forge a new chronicle','Создать новую хронику'],beginChronicle:['Begin chronicle ✦','Начать хронику ✦'],chronicleTitle:['Chronicle title','Название хроники'],openingGreeting:['Opening greeting','Начальное приветствие'],startingModel:['Model & thinking','Модель и размышления'],providers:['Providers & keys','Провайдеры и ключи'],display:['Display & motion','Вид и движение'],intensity:['Motion intensity','Интенсивность движения'],scale:['Text size','Размер текста'],shortcut:['Send with','Отправлять по'],key:['API key','Ключ API'],notSet:['Not set','Не задан'],configured:['Configured','Настроен'],refresh:['Refresh models','Обновить модели'],models:['models','моделей'],keyless:['No key required','Ключ не нужен'],pull:['Pull model','Скачать модель'],tag:['Tag or URL (ollama.com / huggingface.co)','Тег или ссылка (ollama.com / huggingface.co)'],helper:['Ollama reasoning model','Модель Ollama для размышлений'],overrides:['Model overrides','Настройки моделей'],inherit:['Detected','По данным модели'],reset:['Reset','Сбросить'],caption:['Image captions','Описания изображений'],captionPrompt:['Caption prompt','Запрос для описания'],downloadMoondream:['Download Moondream2','Скачать Moondream2'],downloadMoondreamNow:['Download Moondream2 now','Скачать Moondream2 сейчас'],sendWithoutCaption:['Send without caption','Отправить без описания'],moondreamMissingTitle:['Moondream2 is not installed','Moondream2 не установлена'],moondreamMissingBody:['This model has no native vision and Image captions are enabled, but Moondream2 is not downloaded in Ollama (~1.7 GB). Download it now or send your message without image captions?','Эта модель не поддерживает зрение, а описания изображений включены, но Moondream2 ещё не скачана в Ollama (~1.7 ГБ). Скачать модель сейчас или отправить сообщение без описаний изображений?'],template:['Prompt template','Шаблон запроса'],presets:['Sampling presets','Пресеты генерации'],topP:['Top P','Top P'],topK:['Top K','Top K'],frequency:['Frequency penalty','Штраф за частоту'],presence:['Presence penalty','Штраф за присутствие'],repeat:['Repeat penalty','Штраф за повтор'],stops:['Stop sequences · one per line','Стоп-строки · по одной на строку'],importOld:['Import Lorekeeper v1','Импорт из Lorekeeper v1'],imported:['Records imported','Записей добавлено'],local:['Local library','Локальная библиотека'],connected:['Connected','Подключено'],loading:['Loading…','Загрузка…'],saved:['Saved','Сохранено'],invalid:['Invalid file or request','Неверный файл или запрос'],conflict:['Library changed. Reload before editing.','Библиотека изменилась. Обновите страницу.'],busy:['Generation already running','Генерация уже запущена'],needKey:['Add a valid API key in Settings.','Укажите действующий ключ API в настройках.'],needHelper:['Select an Ollama reasoning model in Settings.','Выберите модель Ollama для размышлений в настройках.'],noVision:['Enable captions or choose a vision model.','Включите описания или выберите модель со зрением.'],overflow:['Increase context or reduce the output reserve.','Увеличьте контекст или уменьшите лимит ответа.'],providerError:['Request failed. Check connection, model and credentials.','Ошибка запроса. Проверьте подключение, модель и ключ.'],ready:['Ready','Готово'],chooseCharacter:['Choose a character','Выберите персонажа'],seconds:['s','с'],more:['More','Ещё'],title:['Title','Название'],running:['Writing…','Пишет…'],prompt:['Prompt','Запрос'],variant:['Variant','Вариант'],image:['Image','Изображение'],enabled:['Enabled','Включено'],installed:['Installed','Установлено'],notInstalled:['Not installed','Не установлено'],thinkingSettings:['Thinking & capabilities','Размышления и возможности'],chooseModel:['Select a model in the inspector.','Выберите модель в инспекторе.']
} as const
export type Key=keyof typeof pairs
function dictionary(index:0|1){return Object.fromEntries(Object.entries(pairs).map(([k,p])=>[k,p[index]])) as Record<Key,string>}
export const labels={en:dictionary(0),ru:dictionary(1)}
export type T=(key:Key)=>string
export function messageCount(n:number,lang:'en'|'ru'){
 const count=n.toLocaleString(lang)
 return lang==='ru'?'Сообщений: '+count:count+(n===1?' message':' messages')
}
export function modelCount(n:number,lang:'en'|'ru'){
 const f=n.toLocaleString(lang)
 if(lang==='en')return f+(n===1?' model':' models')
 const m10=n%10,m100=n%100
 return f+(m10===1&&m100!==11?' модель':m10>=2&&m10<=4&&(m100<12||m100>14)?' модели':' моделей')
}
export function defaultPersonaLabel(personas:{id:string;name:string}[],defaultId:string,t:T){
 const p=personas.find(x=>x.id===defaultId)
 return `${p?.name||t('noneShort')} (${t('defaultShort')})`
}
