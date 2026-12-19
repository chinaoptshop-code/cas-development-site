#!/usr/bin/env python3
"""Проєкти-концепти CAS у портфоліо (Михайло 17.12.2026: «додати як цілі проекти і придумати назви і описи з тих картинок які згенеровані»).

  python3 tools/site/concepts.py img     # фото з банку на SSD (CAS_BANK) → img/p/cx-<slug>-<n>-{400,900,1600}.webp (далі tools/img/build.py — AVIF)
  python3 tools/site/concepts.py         # сторінки proekty/<slug>.html (uk), casetext.json, caselang/{ru,en}.json, uk-portfolio.json, sitemap.xml

Запускати вручну після зміни даних, далі tools/build-all.sh. Статус усюди — «Концепт»: це візуалізації концепції, а не реалізовані
обʼєкти чи роботи для клієнта, тому без площ, адрес, дат і слова «реалізовано». Мови: uk, ru, en; у портфоліо решти мов концептів немає
(caselang.portfolio пропускає проєкти без перекладу). Розмітка — зі сторінки наявного проєкту того самого типу (TPL): ціни, послуга, заявка.
"""
import html, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BANK = os.environ.get('CAS_BANK', '/Volumes/CAS-Mac/Media/higgsfield/bank/sets')
B = 'https://cas-develop.com'
e = html.escape
ST = ('Концепт', 'Концепт', 'Concept')
# результат — за типом обʼєкта (без нових цін)
RES = {
    'house': ('Концепція студії: архітектура, матеріали й світло на 3D-візуалізаціях. Під вашу ділянку робимо планування, робочі креслення й кошторис.',
              'Концепция студии: архитектура, материалы и свет на 3D-визуализациях. Под ваш участок делаем планировку, рабочие чертежи и смету.',
              'A studio concept: architecture, materials and lighting shown in 3D visualisations. For your plot we prepare the layout, working drawings and a cost estimate.'),
    'int': ('Концепція студії: матеріали, меблі й світло на 3D-візуалізаціях. Під ваше приміщення робимо планування, робочі креслення й кошторис.',
            'Концепция студии: материалы, мебель и свет на 3D-визуализациях. Под ваше помещение делаем планировку, рабочие чертежи и смету.',
            'A studio concept: materials, furniture and lighting shown in 3D visualisations. For your space we prepare the layout, working drawings and a cost estimate.'),
}
# slug: назва, шаблон, тип для фільтра, RES, кадри банку, (тип обʼєкта uk/ru/en), (опис), (завдання), (рішення 1), (рішення 2), [(що зробили)]
C = [
 dict(slug='pine-villa', name='Pine Villa', tpl='a-frame-house', k=['house'], res='house', im=[f'minimal-villa/0{i}' for i in (1, 2, 3, 4, 5)],
  svc=('/proektuvannia-budynku-kyiv', 'Проєктування будинку'),
  kind=('вілла з басейном', 'вилла с бассейном', 'villa with a pool'),
  d=('Двоповерхова вілла серед сосон: світлий фасад, дерево й панорамні вікна до басейну', 'Двухэтажная вилла среди сосен: светлый фасад, дерево и панорамные окна к бассейну', 'A two-storey villa among pines: a light façade, timber and panoramic windows facing the pool'),
  task=('Показати, як зібрати в одну композицію дім, терасу й басейн, щоб вітальня влітку продовжувалась надворі.', 'Показать, как собрать в одну композицию дом, террасу и бассейн, чтобы гостиная летом продолжалась на улице.', 'To show how a house, a terrace and a pool can form one composition, so that in summer the living room continues outdoors.'),
  s1=('Нижній поверх відкритий до саду розсувним склом, верхній — деревʼяний обʼєм, що нависає над терасою й дає тінь.', 'Нижний этаж открыт в сад раздвижным остеклением, верхний — деревянный объём, который нависает над террасой и даёт тень.', 'The ground floor opens to the garden through sliding glass; the upper one is a timber volume that overhangs the terrace and gives shade.'),
  s2=('Підлога вітальні й тераса — в одному рівні й одному камені. Увечері працює приховане світло під карнизами та в саду.', 'Пол гостиной и терраса — в одном уровне и одном камне. Вечером работает скрытый свет под карнизами и в саду.', 'The living-room floor and the terrace share one level and one stone. In the evening, concealed lighting works under the eaves and in the garden.'),
  did=[('архітектура вілли', 'архитектура виллы', 'villa architecture'), ('тераса й басейн', 'терраса и бассейн', 'terrace and pool'), ('матеріали фасаду', 'материалы фасада', 'façade materials'), ('3D-візуалізації',) + ('3D-визуализации', '3D visualisations')]),
 dict(slug='oak-house', name='Oak House', tpl='a-frame-house', k=['house'], res='house', im=[f'house-two-storey/0{i}' for i in (1, 2, 3, 4, 5)],
  svc=('/proektuvannia-budynku-kyiv', 'Проєктування будинку'),
  kind=('двоповерховий будинок', 'двухэтажный дом', 'two-storey house'),
  d=('Двоповерховий будинок для родини: двосхилий дах, дубове обшиття й тераса під навісом', 'Двухэтажный дом для семьи: двускатная крыша, дубовая обшивка и терраса под навесом', 'A two-storey family house: a gable roof, oak cladding and a covered terrace'),
  task=('Будинок для постійного життя з простою формою, яку реально збудувати без складних вузлів.', 'Дом для постоянной жизни с простой формой, которую реально построить без сложных узлов.', 'A house for year-round living with a simple shape that can be built without complex details.'),
  s1=('Класичний двосхилий дах із металу, білий тиньк і дубові ламелі на другому поверсі. Гараж прибудований і не забирає вид у сад.', 'Классическая двускатная крыша из металла, белая штукатурка и дубовые ламели на втором этаже. Гараж пристроен и не забирает вид в сад.', 'A classic metal gable roof, white render and oak slats on the upper floor. The garage is attached and does not block the view of the garden.'),
  s2=('Тераса під навісом — просто з вітальні: стіл стоїть у тіні й не мокне під дощем. Кутові вікна дають світло з двох боків.', 'Терраса под навесом — прямо из гостиной: стол стоит в тени и не мокнет под дождём. Угловые окна дают свет с двух сторон.', 'The covered terrace opens straight from the living room, so the table stays in the shade and out of the rain. Corner windows bring in light from two sides.'),
  did=[('архітектура будинку', 'архитектура дома', 'house architecture'), ('фасад і покрівля', 'фасад и кровля', 'façade and roof'), ('благоустрій ділянки', 'благоустройство участка', 'landscaping'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='forest-retreat', name='Forest Retreat', tpl='kitana-beach', k=['comm'], res='house', im=[f'forest-retreat-cabins/0{i}' for i in (2, 1, 3, 4, 5)],
  kind=('будиночки в лісі', 'домики в лесу', 'forest cabins'),
  d=('Будиночки для відпочинку в горах: чорне дерево, скляний фасад і камін у кожному', 'Домики для отдыха в горах: чёрное дерево, стеклянный фасад и камин в каждом', 'Holiday cabins in the mountains: black timber, a glass front and a fireplace in each'),
  task=('Невелика база відпочинку, яку можна запускати чергами: спершу один будиночок, далі решта за тим самим проєктом.', 'Небольшая база отдыха, которую можно запускать очередями: сначала один домик, потом остальные по тому же проекту.', 'A small retreat that can open in stages: one cabin first, then the rest to the same design.'),
  s1=('Один модуль повторюється на схилі й розвернутий так, щоб із вікон було видно ліс, а не сусідів.', 'Один модуль повторяется на склоне и развёрнут так, чтобы из окон был виден лес, а не соседи.', 'One module repeats along the slope, turned so that the windows face the forest rather than the neighbours.'),
  s2=('Усередині вітальня з каміном, кухня й стіл в одному просторі. Між будиночками — камʼяна доріжка з низьким світлом.', 'Внутри гостиная с камином, кухня и стол в одном пространстве. Между домиками — каменная дорожка с низким светом.', 'Inside, the lounge with a fireplace, the kitchen and the table share one space. A stone path with low lighting links the cabins.'),
  did=[('концепція комплексу', 'концепция комплекса', 'resort concept'), ('архітектура будиночка', 'архитектура домика', 'cabin architecture'), ('інтерʼєр', 'интерьер', 'interior'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='evening-garden', name='Evening Garden', tpl='a-frame-house', k=['land', 'house'], res='house', im=[f'garden-terrace/0{i}' for i in (2, 1, 3, 4, 5)],
  svc=('/landshaftnyi-dyzain-kyiv', 'Ландшафтний дизайн'),
  kind=('сад із терасою', 'сад с террасой', 'garden with a terrace'),
  d=('Сад із терасою, яким користуються ввечері: низьке світло, трави й камʼяна стежка', 'Сад с террасой, которым пользуются вечером: низкий свет, травы и каменная дорожка', 'A garden with a terrace made for evenings: low lighting, grasses and a stone path'),
  task=('Зробити невелику ділянку місцем для вечора: поставити стіл, дивани й світло, не забравши газон.', 'Сделать небольшой участок местом для вечера: поставить стол, диваны и свет, не забрав газон.', 'To turn a small plot into a place for evenings, with a table, sofas and lighting, while keeping the lawn.'),
  s1=('Тераса з дерева тягнеться вздовж будинку: з одного боку стіл, з іншого — мʼяка зона. Газон лишається вільним.', 'Терраса из дерева тянется вдоль дома: с одной стороны стол, с другой — мягкая зона. Газон остаётся свободным.', 'A timber terrace runs along the house, with the table on one side and a lounge on the other. The lawn stays open.'),
  s2=('По краю — трави, гортензії й низькі ліхтарі вздовж стежки. Живопліт закриває ділянку від вулиці.', 'По краю — травы, гортензии и низкие фонари вдоль дорожки. Живая изгородь закрывает участок от улицы.', 'Grasses, hydrangeas and low lights line the path. A hedge screens the plot from the street.'),
  did=[('генплан ділянки', 'генплан участка', 'plot layout'), ('тераса й доріжки', 'терраса и дорожки', 'terrace and paths'), ('озеленення', 'озеленение', 'planting'), ('вуличне освітлення', 'уличное освещение', 'outdoor lighting')]),
 dict(slug='skyline-penthouse', name='Skyline Penthouse', tpl='diamond', k=['flat'], res='int', im=[f'penthouse-living/0{i}' for i in (1, 2, 3, 4, 5)],
  kind=('двоповерховий пентхаус', 'двухуровневый пентхаус', 'two-level penthouse'),
  d=('Двоповерховий пентхаус із панорамою міста: травертиновий камін на дві висоти й округлі дивани', 'Двухуровневый пентхаус с панорамой города: травертиновый камин на две высоты и округлые диваны', 'A two-level penthouse with a city view: a double-height travertine fireplace and curved sofas'),
  task=('Зробити простір на два поверхи затишним, щоб у ньому хотілося сидіти, а не лише дивитися у вікно.', 'Сделать двусветное пространство уютным, чтобы в нём хотелось сидеть, а не только смотреть в окно.', 'To make a double-height space feel cosy, a place to sit in rather than just look out from.'),
  s1=('Центр вітальні — камін у травертині на всю висоту. Дивани стоять навколо нього, а не вздовж стін.', 'Центр гостиной — камин в травертине на всю высоту. Диваны стоят вокруг него, а не вдоль стен.', 'The centre of the living room is a full-height travertine fireplace. The sofas gather around it instead of lining the walls.'),
  s2=('Темна деревʼяна підлога й тепле світло в нішах збирають великий обʼєм. Обідня зона — під балконом другого рівня.', 'Тёмный деревянный пол и тёплый свет в нишах собирают большой объём. Обеденная зона — под балконом второго уровня.', 'A dark timber floor and warm light in the niches pull the large volume together. The dining area sits under the upper-level gallery.'),
  did=[('концепція інтерʼєру', 'концепция интерьера', 'interior concept'), ('камін', 'камин', 'fireplace'), ('підбір меблів і світла', 'подбор мебели и света', 'furniture and lighting selection'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='travertine-house', name='Travertine House', tpl='diamond', k=['house'], res='int',
  im=['minimal-kitchen/01', 'minimal-bathroom-master/01', 'minimal-guest-room/01', 'minimal-dressing-room/01', 'minimal-kitchen/03', 'minimal-bathroom-master/02', 'minimal-dressing-room/03', 'minimal-kitchen/05'],
  svc=('/dyzain-interieru-budynku-kyiv', 'Дизайн інтерʼєру будинку'),
  kind=('інтерʼєр будинку', 'интерьер дома', 'house interior'),
  d=('Інтерʼєр будинку в трьох матеріалах: травертин, світлий дуб і тепла штукатурка', 'Интерьер дома в трёх материалах: травертин, светлый дуб и тёплая штукатурка', 'A house interior in three materials: travertine, light oak and warm plaster'),
  task=('Звести весь будинок до кількох матеріалів, щоб кухня, спальня й ванна читались як одне ціле.', 'Свести весь дом к нескольким материалам, чтобы кухня, спальня и ванная читались как одно целое.', 'To bring the whole house down to a few materials so that the kitchen, bedroom and bathroom read as one.'),
  s1=('На кухні — травертиновий острів і фасади без ручок. Той самий камінь повторюється у ванній і на острові гардеробної.', 'На кухне — травертиновый остров и фасады без ручек. Тот же камень повторяется в ванной и на острове гардеробной.', 'The kitchen has a travertine island and handleless fronts. The same stone returns in the bathroom and on the dressing-room island.'),
  s2=('Люстр майже немає: світло сховане в стелі, нішах і під шафами. Декор — гілки оливи й кераміка.', 'Люстр почти нет: свет спрятан в потолке, нишах и под шкафами. Декор — ветки оливы и керамика.', 'There are almost no chandeliers: the light is hidden in the ceiling, the niches and under the cabinets. Olive branches and ceramics are the only decor.'),
  did=[('концепція інтерʼєру', 'концепция интерьера', 'interior concept'), ('кухня й гардеробна', 'кухня и гардеробная', 'kitchen and dressing room'), ('ванна кімната', 'ванная комната', 'bathroom'), ('сценарії світла', 'сценарии света', 'lighting scenes')]),
 dict(slug='linen-office', name='Linen Office', tpl='office-chicago', k=['comm'], res='int',
  im=['office-reception-minimal/01', 'architecture-office/01', 'architecture-office/02', 'office-reception-minimal/03', 'architecture-office/04', 'architecture-office/05'],
  kind=('офіс із рецепцією', 'офис с ресепшн', 'office with a reception'),
  d=('Офіс із рецепцією для невеликої команди: травертинова стійка, дерево й робочі місця вздовж вікон', 'Офис с ресепшн для небольшой команды: травертиновая стойка, дерево и рабочие места вдоль окон', 'An office with a reception for a small team: a travertine desk, timber and workplaces along the windows'),
  task=('Офіс, у який не соромно запросити клієнта і в якому команді тихо й світло працювати.', 'Офис, в который не стыдно пригласить клиента и в котором команде тихо и светло работать.', 'An office you are happy to invite a client to and where the team has quiet and daylight to work in.'),
  s1=('Гостя зустрічає стійка з травертину на тлі деревʼяних ламелей, поруч мʼяка зона для очікування.', 'Гостя встречает стойка из травертина на фоне деревянных ламелей, рядом мягкая зона ожидания.', 'Visitors are met by a travertine desk against timber slats, with a soft waiting area beside it.'),
  s2=('Робочі столи стоять уздовж вікон, посередині — стіл для макетів. Переговорна відокремлена склом: звук лишається всередині, світло проходить далі.', 'Рабочие столы стоят вдоль окон, посередине — стол для макетов. Переговорная отделена стеклом: звук остаётся внутри, свет проходит дальше.', 'Desks stand along the windows, with a model table in the middle. The meeting room is behind glass, so sound stays in while light passes through.'),
  did=[('концепція офісу', 'концепция офиса', 'office concept'), ('рецепція', 'ресепшн', 'reception'), ('робочі місця й переговорна', 'рабочие места и переговорная', 'workplaces and meeting room'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='emerald-hall', name='Emerald Hall', tpl='yacht-restaurant', k=['comm'], res='int', im=[f'restaurant-hall/0{i}' for i in (1, 2, 3, 4, 5)],
  kind=('ресторан із баром', 'ресторан с баром', 'restaurant with a bar'),
  d=('Ресторан із довгим баром: смарагдовий оксамит, мармур, терацо й арочні вікна', 'Ресторан с длинным баром: изумрудный бархат, мрамор, терраццо и арочные окна', 'A restaurant with a long bar: emerald velvet, marble, terrazzo and arched windows'),
  task=('Зал, у якому зручно і вдвох біля бару, і великою компанією, без відчуття їдальні.', 'Зал, в котором удобно и вдвоём у бара, и большой компанией, без ощущения столовой.', 'A dining room that works both for two at the bar and for a large party, without feeling like a canteen.'),
  s1=('Вздовж залу — мармуровий бар, навпроти — напівкруглі дивани. Вони ділять простір на частини без перегородок.', 'Вдоль зала — мраморный бар, напротив — полукруглые диваны. Они делят пространство на части без перегородок.', 'A marble bar runs the length of the room, facing semicircular sofas that divide the space without partitions.'),
  s2=('Підлога з терацо не боїться потоку гостей. Круглі світильники висять на різній висоті й дають мʼяке світло на столи.', 'Пол из терраццо не боится потока гостей. Круглые светильники висят на разной высоте и дают мягкий свет на столы.', 'The terrazzo floor copes with heavy traffic. Globe lamps hang at different heights and cast a soft light on the tables.'),
  did=[('концепція закладу', 'концепция заведения', 'venue concept'), ('зал і бар', 'зал и бар', 'dining room and bar'), ('меблі та світло', 'мебель и свет', 'furniture and lighting'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='sand-hotel', name='Sand Hotel & Spa', tpl='yacht-restaurant', k=['comm'], res='int',
  im=['hotel-spa/04', 'boutique-hotel-suite/01', 'hotel-spa/01', 'boutique-hotel-suite/04', 'hotel-spa/03', 'boutique-hotel-suite/02'],
  svc=('/dyzain-hotelu-kyiv', 'Дизайн і ремонт готелю'),
  kind=('бутик-готель зі спа', 'бутик-отель со спа', 'boutique hotel and spa'),
  d=('Номери й спа бутик-готелю: басейн під скляним дахом, пісочні стіни й дерево', 'Номера и спа бутик-отеля: бассейн под стеклянной крышей, песочные стены и дерево', 'Rooms and spa of a boutique hotel: a pool under a glass roof, sand-coloured walls and timber'),
  task=('Обʼєднати номери й спа однією палітрою, щоб гість упізнавав готель у кожному приміщенні.', 'Объединить номера и спа одной палитрой, чтобы гость узнавал отель в каждом помещении.', 'To tie the rooms and the spa together with one palette, so that guests recognise the hotel in every space.'),
  s1=('У номері ванна відкрита до спальні й відділяється склом, а ліжко розвернуте до вікна.', 'В номере ванная открыта в спальню и отделяется стеклом, а кровать развёрнута к окну.', 'In the room, the bathroom opens to the bedroom behind glass, and the bed faces the window.'),
  s2=('Басейн освітлює денне світло крізь скляний дах. Лежаки стоять у нішах, тож гості не заважають одне одному.', 'Бассейн освещает дневной свет сквозь стеклянную крышу. Лежаки стоят в нишах, поэтому гости не мешают друг другу.', 'Daylight reaches the pool through the glass roof. Loungers sit in niches, so guests do not disturb each other.'),
  did=[('концепція готелю', 'концепция отеля', 'hotel concept'), ('дизайн номера', 'дизайн номера', 'room design'), ('спа й басейн', 'спа и бассейн', 'spa and pool'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='arc-beauty', name='Arc Beauty Studio', tpl='dolls-salon', k=['comm'], res='int', im=[f'beauty-studio-minimal/0{i}' for i in (1, 2, 3, 4, 5)],
  kind=('салон краси', 'салон красоты', 'beauty salon'),
  d=('Салон краси в теплих бежевих тонах: овальні дзеркала, арка й приховане світло', 'Салон красоты в тёплых бежевых тонах: овальные зеркала, арка и скрытый свет', 'A beauty salon in warm beige: oval mirrors, an arch and concealed lighting'),
  task=('Салон, де майстру добре видно роботу, а клієнтка добре виглядає в дзеркалі.', 'Салон, где мастеру хорошо видно работу, а клиентка хорошо выглядит в зеркале.', 'A salon where the stylist sees the work clearly and the client looks good in the mirror.'),
  s1=('Робочі місця — вздовж однієї стіни, з овальними дзеркалами й рівним світлом без різких тіней на обличчі.', 'Рабочие места — вдоль одной стены, с овальными зеркалами и ровным светом без резких теней на лице.', 'The workstations line one wall, with oval mirrors and even light that casts no harsh shadows on the face.'),
  s2=('Арка відділяє рецепцію від зали. Косметика й інструмент — у відкритих нішах і шухлядах під стільницею.', 'Арка отделяет ресепшн от зала. Косметика и инструмент — в открытых нишах и ящиках под столешницей.', 'An arch separates the reception from the main room. Products and tools sit in open niches and in drawers under the counter.'),
  did=[('концепція салону', 'концепция салона', 'salon concept'), ('робочі місця майстрів', 'рабочие места мастеров', 'stylist workstations'), ('світло для роботи', 'рабочий свет', 'task lighting'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 # 19.12.2026, Михайло: «зробимо з тих генерацій що є з хігсфілда ще якісь проекти» — лише наявні кадри банку (Drive «CAS — банк серій Higgsfield»)
 dict(slug='cellar-lounge', name='Cellar Lounge', tpl='yacht-restaurant', k=['comm'], res='int', im=[f'wine-bar-minimal/0{i}' for i in (1, 5, 2, 3, 4)],
  kind=('винний бар', 'винный бар', 'wine bar'),
  d=('Винний бар зі стійками з травертину, дубовою винною стіною з підсвіткою й мікроцементною підлогою', 'Винный бар со стойками из травертина, дубовой винной стеной с подсветкой и микроцементным полом', 'A wine bar with travertine counters, a lit oak wine wall and a microcement floor'),
  task=('Невеликий бар, де вино стає головною декорацією, а гостям зручно сидіти за стійкою весь вечір.', 'Небольшой бар, где вино становится главной декорацией, а гостям удобно сидеть за стойкой весь вечер.', 'A small bar where the wine is the main decoration and guests are comfortable at the counter all evening.'),
  s1=('Уздовж стіни — дубові полиці на кілька сотень пляшок, кожен ряд має теплу підсвітку. Вино видно від самого входу, і воно працює як вітрина.', 'Вдоль стены — дубовые полки на несколько сотен бутылок, у каждого ряда тёплая подсветка. Вино видно от самого входа, и оно работает как витрина.', 'Oak shelves for several hundred bottles run along the wall, each row with warm lighting. The wine is visible from the entrance and works as a display.'),
  s2=('Острівні стійки з травертину мають LED-лінію знизу, стільці — у бежевій шкірі. Чорна трекова лінія над стійками світить на стільницю, а не в очі.', 'Островные стойки из травертина с LED-линией снизу, стулья — в бежевой коже. Чёрная трековая линия над стойками светит на столешницу, а не в глаза.', 'The travertine island counters have an LED strip underneath, and the stools are in beige leather. A black track line above the counters lights the top, not the guests’ eyes.'),
  did=[('концепція бару', 'концепция бара', 'bar concept'), ('винна стіна й стійки', 'винная стена и стойки', 'wine wall and counters'), ('світло залу', 'свет зала', 'room lighting'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='birch-row', name='Birch Row', tpl='a-frame-house', k=['house'], res='house', im=[f'minimal-townhouse-exterior/0{i}' for i in (1, 2, 3, 4, 5)],
  svc=('/proektuvannia-budynku-kyiv', 'Проєктування будинку'),
  kind=('ряд таунхаусів', 'ряд таунхаусов', 'townhouse row'),
  d=('Ряд таунхаусів зі світлої цегли: дубові двері, чорні рами вікон, травертинові сходи й трави біля входу', 'Ряд таунхаусов из светлого кирпича: дубовые двери, чёрные рамы окон, травертиновые ступени и травы у входа', 'A row of light-brick townhouses: oak doors, black window frames, travertine steps and grasses by the entrance'),
  task=('Таунхаус, де кожна секція має власний вхід, палісадник і сад, а весь ряд виглядає спокійно й цілісно.', 'Таунхаус, где у каждой секции свой вход, палисадник и сад, а весь ряд выглядит спокойно и цельно.', 'A townhouse where each unit has its own entrance, front garden and back garden, while the whole row looks calm and unified.'),
  s1=('Фасад — світла цегла з дубовими дверима й великими вікнами в чорних рамах. До входу ведуть травертинові сходинки з підсвіткою, поруч — трави й молоді дерева.', 'Фасад — светлый кирпич с дубовыми дверями и большими окнами в чёрных рамах. К входу ведут травертиновые ступени с подсветкой, рядом — травы и молодые деревья.', 'The façade is light brick with oak doors and large black-framed windows. Lit travertine steps lead to each entrance, with grasses and young trees beside them.'),
  s2=('За кожною секцією — власний сад. Вітальня на першому поверсі відкрита до вулиці великим склом, тож удень у домі багато світла.', 'За каждой секцией — собственный сад. Гостиная на первом этаже открыта на улицу большим остеклением, поэтому днём в доме много света.', 'Each unit has its own garden at the back. The ground-floor living room opens to the street through large glazing, so the house gets plenty of daylight.'),
  did=[('архітектура таунхауса', 'архитектура таунхауса', 'townhouse architecture'), ('фасади й матеріали', 'фасады и материалы', 'façades and materials'), ('вхідна зона й озеленення', 'входная зона и озеленение', 'entrance and planting'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='olive-house', name='Olive House', tpl='diamond', k=['house'], res='int', im=[f'olive-house/0{i}' for i in (1, 2, 3, 4, 5, 6)],
  svc=('/dyzain-interieru-budynku-kyiv', 'Дизайн інтерʼєру будинку'),
  kind=('інтерʼєр будинку', 'интерьер дома', 'house interior'),
  d=('Бібліотека, кабінет і дитяча в будинку серед олив: дуб, травертин і багато денного світла', 'Библиотека, кабинет и детская в доме среди олив: дуб, травертин и много дневного света', 'A library, a study and a children’s room in a house among olive trees: oak, travertine and plenty of daylight'),
  task=('Три тихі кімнати в одному будинку: де читати, де працювати й де спати двом дітям.', 'Три тихие комнаты в одном доме: где читать, где работать и где спать двум детям.', 'Three quiet rooms in one house: one to read in, one to work in and one where two children sleep.'),
  s1=('У бібліотеці дубові стелажі йдуть від підлоги до стелі з підсвіткою полиць, а крісло стоїть біля скляної стіни в сад. У кабінеті довгий дубовий стіл під вікном і ніша з травертином.', 'В библиотеке дубовые стеллажи идут от пола до потолка с подсветкой полок, а кресло стоит у стеклянной стены в сад. В кабинете длинный дубовый стол у окна и ниша с травертином.', 'In the library, oak shelving runs floor to ceiling with lit shelves, and an armchair sits by the glass wall to the garden. The study has a long oak desk under the window and a travertine niche.'),
  s2=('У дитячій — вбудоване двоярусне ліжко з дуба з ящиками під нижнім місцем, полиці з підсвіткою й круглий килим для ігор. Шафи сховані в стінах, тож кімнати лишаються вільними.', 'В детской — встроенная двухъярусная кровать из дуба с ящиками под нижним местом, полки с подсветкой и круглый ковёр для игр. Шкафы спрятаны в стенах, поэтому комнаты остаются свободными.', 'The children’s room has a built-in oak bunk bed with drawers under the lower bunk, lit shelves and a round play rug. Wardrobes are built into the walls, so the rooms stay uncluttered.'),
  did=[('бібліотека', 'библиотека', 'library'), ('кабінет', 'кабинет', 'study'), ('дитяча кімната', 'детская комната', 'children’s room'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='pechersk-apartment', name='Pechersk Apartment', tpl='diamond', k=['flat'], res='int', im=[f'minimal-bedroom/0{i}' for i in (4, 1, 3, 2, 5)],
  kind=('спальня в квартирі', 'спальня в квартире', 'apartment bedroom'),
  d=('Спальня з видом на Лавру: тканинні панелі за ліжком, травертинові тумби й шафи на всю стіну без ручок', 'Спальня с видом на Лавру: тканевые панели за кроватью, травертиновые тумбы и шкафы во всю стену без ручек', 'A bedroom overlooking the Lavra: fabric panels behind the bed, travertine bedside tables and handleless full-wall wardrobes'),
  task=('Спокійна спальня, де головне — вид з вікна, а все інше не відволікає.', 'Спокойная спальня, где главное — вид из окна, а всё остальное не отвлекает.', 'A calm bedroom where the view is the main feature and nothing else distracts from it.'),
  s1=('Стіна за ліжком оббита тканинними панелями з підсвіткою вздовж стелі. Біля ліжка — травертинові тумби й чорні підвісні світильники замість настільних ламп.', 'Стена за кроватью обтянута тканевыми панелями с подсветкой вдоль потолка. У кровати — травертиновые тумбы и чёрные подвесные светильники вместо настольных ламп.', 'The wall behind the bed is covered in fabric panels with lighting along the ceiling. Travertine bedside tables and black pendant lights stand in for table lamps.'),
  s2=('Навпроти — шафи на всю стіну з гладкими фасадами без ручок. У стелі тонка трекова лінія, підлога зі світлого дуба, на вікні щільні штори й тюль.', 'Напротив — шкафы во всю стену с гладкими фасадами без ручек. В потолке тонкая трековая линия, пол из светлого дуба, на окне плотные шторы и тюль.', 'Opposite, full-wall wardrobes have smooth handleless fronts. A slim track line runs in the ceiling, the floor is light oak, and the window has heavy curtains and sheers.'),
  did=[('планування спальні', 'планировка спальни', 'bedroom layout'), ('стіна за ліжком і світло', 'стена за кроватью и свет', 'bed wall and lighting'), ('система зберігання', 'система хранения', 'storage'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
 dict(slug='lumen-showroom', name='Lumen Showroom', tpl='dolls-salon', k=['comm'], res='int', im=[f'showroom-lighting-minimal/0{i}' for i in (4, 3, 2, 1, 5)],
  kind=('шоурум світла', 'шоурум света', 'lighting showroom'),
  d=('Шоурум світильників: дубові подіуми, лампи з травертину, кільцеві й підвісні світильники на тлі темних стін', 'Шоурум светильников: дубовые подиумы, лампы из травертина, кольцевые и подвесные светильники на фоне тёмных стен', 'A lighting showroom: oak plinths, travertine lamps, ring and pendant lights against dark walls'),
  task=('Шоурум, де кожен світильник видно окремо, а покупець бачить, як він світить в інтерʼєрі.', 'Шоурум, где каждый светильник виден отдельно, а покупатель видит, как он светит в интерьере.', 'A showroom where each light is seen on its own and buyers can see how it works in a real interior.'),
  s1=('Світильники стоять на дубових подіумах різної висоти, тож їх легко роздивитися з будь-якої точки залу. Темні стіни й стеля дають контраст, і світло ламп видно краще.', 'Светильники стоят на дубовых подиумах разной высоты, поэтому их легко рассмотреть из любой точки зала. Тёмные стены и потолок дают контраст, и свет ламп виден лучше.', 'The lights stand on oak plinths of different heights, so they are easy to see from anywhere in the room. Dark walls and ceiling give contrast, so the lamps’ light shows better.'),
  s2=('Загальне світло дає чорна трекова система з поворотними спотами. Уздовж скляної стіни — сад з оливами, а в глибині — ніша з підсвіткою для консультацій.', 'Общий свет даёт чёрная трековая система с поворотными спотами. Вдоль стеклянной стены — сад с оливами, а в глубине — ниша с подсветкой для консультаций.', 'General light comes from a black track system with adjustable spots. An olive garden runs along the glass wall, and a lit niche at the back is used for consultations.'),
  did=[('концепція шоуруму', 'концепция шоурума', 'showroom concept'), ('подіуми й експозиція', 'подиумы и экспозиция', 'plinths and display'), ('сценарії світла', 'сценарии света', 'lighting scenes'), ('3D-візуалізації', '3D-визуализации', '3D visualisations')]),
]
META = ('Концепт CAS Development: візуалізації, матеріали.', 'Концепт CAS Development: визуализации, материалы.', 'CAS Development concept.')
LAND_LI = ('Ландшафтний дизайн — від $50/сотку', 'Ландшафтный дизайн — от $50/сотку', 'Landscape design — from $50 per 100 m²')
cap = lambda s: s[0].upper() + s[1:]


def base(c, i):
    return f'img/p/cx-{c["slug"]}-{i + 1}'


def images():
    from PIL import Image
    for c in C:
        for i, p in enumerate(c['im']):
            if all(os.path.exists(os.path.join(ROOT, f'{base(c, i)}-{w}.webp')) for w in (400, 900, 1600)):
                continue  # уже нарізано: банк потрібен лише для нових кадрів
            src = next(os.path.join(BANK, p + x) for x in ('.png', '.jpg') if os.path.exists(os.path.join(BANK, p + x)))
            im = Image.open(src).convert('RGB')
            for w in (400, 900, 1600):
                o = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
                for q in (80, 74, 68, 62):
                    o.save(os.path.join(ROOT, f'{base(c, i)}-{w}.webp'), 'WEBP', quality=q, method=6)
                    if os.path.getsize(os.path.join(ROOT, f'{base(c, i)}-{w}.webp')) < {400: 45e3, 900: 130e3, 1600: 320e3}[w]:
                        break
    print('фото:', sum(len(c['im']) for c in C) * 3)


def size(c, i):
    from PIL import Image
    return Image.open(os.path.join(ROOT, base(c, i) + '-900.webp')).size


def page(c):
    """uk-сторінка: розмітка й ціни — зі сторінки-шаблону того самого типу, тексти й фото — з C."""
    s = open(os.path.join(ROOT, f'proekty/{c["tpl"]}.html'), encoding='utf-8').read()
    n, slug, d, kind = c['name'], c['slug'], c['d'][0], c['kind'][0]
    en, url = e(n), f'{B}/proekty/{slug}'
    sub = lambda rx, new, s, cnt=1: re.sub(rx, lambda m: new, s, count=cnt, flags=re.S)
    s = re.sub(r'<link rel="alternate" hreflang=[^>]*>\n?', '', s)
    src = ', '.join(f'/{base(c, 0)}-{w}.webp {w}w' for w in (400, 900, 1600))
    W, H = size(c, 0)
    s = sub(r'<link rel="preload" as="image"[^>]*>', f'<link rel="preload" as="image" data-lcp fetchpriority="high" href="/{base(c, 0)}-900.webp" imagesrcset="{src}" imagesizes="(max-width:767px) calc(100vw - 32px), 902px">', s)
    s = sub(r'<title>.*?</title>', f'<title>{en} — {e(kind)} | CAS Development</title>', s)
    s = sub(r'<meta name="description"[^>]*>', f'<meta name="description" content="{e(d)}. {META[0]}">', s)
    s = sub(r'<link rel="canonical"[^>]*>', f'<link rel="canonical" href="{url}">', s)
    s = sub(r'<meta property="og:title"[^>]*>', f'<meta property="og:title" content="{en} — {e(cap(kind))}">', s)
    s = sub(r'<meta property="og:description"[^>]*>', f'<meta property="og:description" content="{e(d)}.">', s)
    s = sub(r'<meta property="og:url"[^>]*>', f'<meta property="og:url" content="{url}">', s)
    s = s.replace(f'/img/og/{c["tpl"]}.jpg', f'/img/og/{slug}.jpg')
    alt = lambda i: f'{n} — {d[0].lower() + d[1:]}, візуалізація {i + 1}'
    im = [f'{B}/{base(c, i)}-900.webp' for i in range(len(c['im']))]
    org = {'@type': 'Organization', 'name': 'CAS Development', 'url': B + '/'}
    ld = {'@context': 'https://schema.org', '@graph': [
        {'@type': 'CreativeWork', 'name': n, 'about': cap(kind), 'creator': {'@id': B + '/#business'}, 'image': im, 'url': url, '@id': url + '#work',
         'description': d + '.', 'inLanguage': 'uk', 'genre': kind, 'creativeWorkStatus': ST[0]},
        {'@type': 'ImageGallery', '@id': url + '#gallery', 'name': n + ' — візуалізації проєкту', 'url': url, 'about': {'@id': url + '#work'},
         'image': [{'@type': 'ImageObject', 'contentUrl': u, 'caption': alt(i), 'creditText': 'CAS Development', 'copyrightNotice': '© CAS Development',
                    'creator': org, 'license': B + '/umovy-korystuvannia', 'acquireLicensePage': B + '/contact'} for i, u in enumerate(im)]},
        {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': a, 'item': b} for i, (a, b) in enumerate(
            [('Головна', B + '/'), ('Портфоліо', B + '/portfolio'), (n, url)])]}]}
    s = sub(r'<script type="application/ld\+json">.*?</script>', '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>', s)
    head, rest = s.split('<main id="main">', 1)
    main, tail = rest.split('</main>', 1)
    kor = re.search(r'<div class="card" id="korotko".*?</div></div>(?=\n</div>)', main, re.S).group(0)
    kor = sub(r'(?<=1fr\)\)">).*?</div></div>(?=<p style="margin:0 0 18px">)', f'<div><b>{e(kind)}</b><span>Обʼєкт</span></div><div><b>{ST[0]}</b><span>Статус</span></div></div>', kor)
    did = ', '.join(x[0] for x in c['did'])
    kor = sub(r'(?<=Що робили:</b> ).*?(?=</p>)', e(did), kor)
    if c.get('svc'):
        h, t = c['svc']
        kor = sub(r'Послуга: <a href="[^"]*"([^>]*)>.*?</a>', f'Послуга: <a href="{h}" style="color:var(--ac)">{t}</a>', kor)
        kor = sub(r'<a class="btn main" href="[^"]*">', f'<a class="btn main" href="{h}#zayavka">', kor)
    if 'land' in c['k']:  # сад — ставка ландшафту, а не інтерʼєру й коробки
        kor = sub(r'(?<=<ul style="list-style:none;padding:0;margin:0 0 6px">).*?(?=</ul>)', f'<li>{LAND_LI[0]}</li>', kor)
    g = ''.join(f'<a href="/{base(c, i)}-900.webp" data-lb="900,1600"><img src="/{base(c, i)}-400.webp" srcset="/{base(c, i)}-400.webp 400w, /{base(c, i)}-900.webp 900w" '
                f'sizes="360px" loading="lazy" decoding="async" width="{size(c, i)[0]}" height="{size(c, i)[1]}" alt="{e(alt(i))}"></a>' for i in range(len(c['im'])))
    order = re.search(r'<section><div class="w">\s*<h2>Замовити схожий проєкт</h2>.*?</section>', main, re.S).group(0)
    order = sub(r'data-service="[^"]*"', f'data-service="Схожий проєкт: {en}"', order)
    if c['tpl'] == 'a-frame-house':
        order = order.replace('<a href="/baza-vidpochynku-pid-klyuch">База відпочинку під ключ</a>', '<a href="/budivnytstvo-budynkiv-kyiv">Будівництво будинків під ключ</a>')
    more = [C[(C.index(c) + j) % len(C)] for j in range(1, 6)]
    rel = ''.join(f'<a href="/proekty/{x["slug"]}">{e(x["name"])}</a>' for x in more)
    li = ''.join(f'<li>{e(x[0])}</li>' for x in c['did'])
    main = f'''
<div class="w crumbs"><a href="/">Головна</a> / <a href="/portfolio">Портфоліо</a> / {en}</div>
<div class="w hero" style="padding-bottom:28px">
  <h1>{en}</h1>
  <div class="price">{e(cap(kind))}</div>
  <img src="/{base(c, 0)}-900.webp" srcset="{src}" sizes="(max-width:767px) calc(100vw - 32px), 902px" fetchpriority="high" decoding="async" width="{W}" height="{H}" alt="{e(n + ' — ' + d[0].lower() + d[1:])}, головне фото" style="display:block;width:100%;max-width:900px;height:auto;margin:0 0 22px;border:1px solid var(--ln)">
  <p>{e(d)}.</p>
  {kor}
</div>
<section><div class="w">
  <h2>Про проєкт</h2>
  <ul>{li}</ul>
</div></section>
<section><div class="w">
  <h2>Візуалізації проєкту</h2>
  <div class="pg">{g}</div>
</div></section>
{order}
<section><div class="w">
  <h2>Інші проєкти</h2>
  <div class="rel">{rel}<a href="/portfolio">Усе портфоліо</a></div>
</div></section>
'''
    tail = tail.replace(f'/proekty/{c["tpl"]}', f'/proekty/{slug}')
    return head + '<main id="main">' + main + '</main>' + tail


def dump(p, d, indent):
    open(os.path.join(ROOT, p), 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=indent) + '\n')


def ind(p):
    m = re.match(r'[\[{]\n( +)', open(os.path.join(ROOT, p), encoding='utf-8').read())
    return len(m.group(1)) if m else None


def data():
    p = 'tools/site/casetext.json'
    ct = json.load(open(os.path.join(ROOT, p), encoding='utf-8'))
    for c in C:
        ct[c['slug']] = dict(task=c['task'][0], sol=[c['s1'][0], c['s2'][0]], res=RES[c['res']][0], links=[list(c['svc'])] if c.get('svc') else ct[c['tpl']]['links'])
    dump(p, ct, ind(p))
    for k, lang in ((1, 'ru'), (2, 'en')):
        p = f'tools/site/caselang/{lang}.json'
        d = json.load(open(os.path.join(ROOT, p), encoding='utf-8'))
        ph = ('визуализация {n}', 'visualisation {n}')[k - 1]
        mainph = ('главное фото', 'main photo')[k - 1]
        d['_common'].update({'Концепт': ST[k], 'Послуги студії': ('Услуги студии', 'Studio services')[k - 1], 'Ремонт офісу під ключ': ('Ремонт офиса под ключ', 'Turnkey office renovation')[k - 1]})
        d['_portfolio'].update({'Концепт': ST[k]})
        for c in C:
            n, t = c['name'], {}
            low = lambda x: x if x.startswith('A-') else x[0].lower() + x[1:]
            t[f'{n} — {c["kind"][0]} | CAS Development'] = f'{n} — {c["kind"][k]} | CAS Development'
            t[f'{c["d"][0]}. {META[0]}'] = f'{c["d"][k]}. {META[k]}'
            t[f'{n} — {cap(c["kind"][0])}'] = f'{n} — {cap(c["kind"][k])}'
            t[c['d'][0] + '.'] = c['d'][k] + '.'
            t[cap(c['kind'][0])] = cap(c['kind'][k]); t[c['kind'][0]] = c['kind'][k]
            t[f'{n} — візуалізації проєкту'] = f'{n} — ' + ('визуализации проекта', 'project visualisations')[k - 1]
            t['Візуалізації проєкту'] = ('Визуализации проекта', 'Project visualisations')[k - 1]
            t.update({f'{n} — {low(c["d"][0])}, візуалізація {i + 1}': f'{n} — {low(c["d"][k])}, ' + ph.replace('{n}', str(i + 1)) for i in range(len(c['im']))})
            t[f'{n} — {low(c["d"][0])}, головне фото'] = f'{n} — {low(c["d"][k])}, {mainph}'
            t['<b1>Що робили:</b> ' + ', '.join(x[0] for x in c['did'])] = ('<b1>Что делали:</b> ', '<b1>Scope:</b> ')[k - 1] + ', '.join(x[k] for x in c['did'])
            t[LAND_LI[0]] = LAND_LI[k]; t['Будівництво будинків під ключ'] = ('Строительство домов под ключ', 'Turnkey house construction')[k - 1]
            for f in ('task', 's1', 's2'):
                t[c[f][0]] = c[f][k]
            t[RES[c['res']][0]] = RES[c['res']][k]
            t.update({x[0]: x[k] for x in c['did']})
            if c.get('svc'):
                nm = {'/proektuvannia-budynku-kyiv': ('Проектирование дома', 'House design'), '/landshaftnyi-dyzain-kyiv': ('Ландшафтный дизайн', 'Landscape design'),
                      '/dyzain-interieru-budynku-kyiv': ('Дизайн интерьера дома', 'House interior design'), '/dyzain-hotelu-kyiv': ('Дизайн и ремонт отеля', 'Hotel design and renovation')}[c['svc'][0]][k - 1]
                t[f'Послуга: <a1>{c["svc"][1]}</a>'] = ('Услуга', 'Service')[k - 1] + f': <a1>{nm}</a>'
                t[f'Детальніше: <a1>{c["svc"][1]}</a>'] = ('Подробнее', 'More')[k - 1] + f': <a1>{nm}</a>'
            tp = {a: b for a, b in d[c['tpl']].items() if c['tpl'] not in a and not a.startswith(('<b1>Що робили', 'Yacht', 'Dolls', 'Office', 'Diamond', 'Kitana', 'A-Frame'))}
            d[c['slug']] = {**{a: b for a, b in tp.items() if 'від $' in a or 'Послуга' in a or 'Детальніше' in a or '<a1>' in a}, **t}
            d['_portfolio'].update({cap(c['kind'][0]): cap(c['kind'][k]), '{N} — ' + c['kind'][0] + ', концепт CAS Development': '{N} — ' + c['kind'][k] + (', концепт CAS Development', ', a CAS Development concept')[k - 1]})
        dump(p, d, ind(p))
    p = 'tools/site/pages/uk-portfolio.json'
    d = json.load(open(os.path.join(ROOT, p), encoding='utf-8'))
    sl = {'/proekty/' + c['slug'] for c in C}
    S = [x for x in d['sections'] if x.get('href') not in sl]
    k = next(i for i, x in enumerate(S) if x['t'] == 'project')
    new = [dict(t='project', id='p-' + c['slug'], h2=c['name'], href='/proekty/' + c['slug'], status=ST[0], meta=cap(c['kind'][0]), k=c['k'],
                items=[dict(img=f'{base(c, 0)}-900.webp', srcset=f'/{base(c, 0)}-400.webp 400w, /{base(c, 0)}-900.webp 900w',
                                                        alt=f'{c["name"]} — {c["kind"][0]}, концепт CAS Development')]) for c in C]
    old = S[k:k + sum(x['t'] == 'project' for x in S)]
    mix = []  # наявні роботи йдуть першими в кожній трійці: два проєкти, один концепт
    while old or new:
        mix += old[:2] + new[:1]; old, new = old[2:], new[1:]
    d['sections'] = S[:k] + mix + [x for x in S[k:] if x['t'] != 'project']
    for x in d['ld_raw']:
        if x.get('mainEntity'):
            it = [y['item'] for y in x['mainEntity']['itemListElement'] if y['item']['url'].replace(B, '') not in sl]
            it += [{'@type': 'CreativeWork', '@id': f'{B}/proekty/{c["slug"]}#work', 'name': c['name'], 'url': f'{B}/proekty/{c["slug"]}', 'creator': {'@id': B + '/#business'}, 'creativeWorkStatus': ST[0]} for c in C]
            x['mainEntity'].update(numberOfItems=len(it), itemListElement=[{'@type': 'ListItem', 'position': i + 1, 'item': y} for i, y in enumerate(it)])
    dump(p, d, ind(p))
    f = os.path.join(ROOT, 'sitemap.xml'); s = open(f, encoding='utf-8').read()
    for c in C:
        for pre in ('', 'ru/', 'en/'):
            u = f'{B}/{pre}proekty/{c["slug"]}'
            if f'<loc>{u}</loc>' not in s:
                im = ''.join(f'<image:image><image:loc>{B}/{base(c, i)}-900.webp</image:loc></image:image>' for i in range(len(c['im']))) if not pre else ''
                s = s.replace('</urlset>', f'  <url><loc>{u}</loc><lastmod>2026-12-17</lastmod>{im}</url>\n</urlset>')
    open(f, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    if 'img' in sys.argv:
        images(); sys.exit()
    data()
    for c in C:
        open(os.path.join(ROOT, f'proekty/{c["slug"]}.html'), 'w', encoding='utf-8').write(page(c))
    print('концепти:', len(C))
