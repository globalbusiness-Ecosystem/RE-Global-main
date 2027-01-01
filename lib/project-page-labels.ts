// Texts of the public project page in the seven site languages. Pure.
import type { Section } from './property-control';
import type { UnitStateName } from './project-page';
import { r, type Row } from './project-units-labels';

export const PAGE_TEXT = {
  units: r('Units', 'الوحدات', 'Lots', 'Unidades', 'Unidades', 'یونٹس', '单元'),
  type: r('Unit type', 'نوع الوحدة', 'Type de lot', 'Tipo de unidad', 'Tipo de unidade', 'یونٹ کی قسم', '单元类型'),
  section: r('Offer', 'نوع العرض', 'Offre', 'Oferta', 'Oferta', 'پیشکش', '交易方式'),
  state: r('Status', 'الحالة', 'Statut', 'Estado', 'Estado', 'حالت', '状态'),
  all: r('All', 'الكل', 'Tous', 'Todos', 'Todos', 'سب', '全部'),
  show: r('Show', 'عرض', 'Afficher', 'Mostrar', 'Mostrar', 'دکھائیں', '显示'),
  none: r('No units to show.', 'لا توجد وحدات للعرض.', 'Aucun lot à afficher.', 'No hay unidades que mostrar.', 'Não há unidades para mostrar.', 'دکھانے کے لیے کوئی یونٹ نہیں۔', '没有可显示的单元。'),
  ground: r('Ground floor', 'الدور الأرضي', 'Rez-de-chaussée', 'Planta baja', 'Térreo', 'گراؤنڈ فلور', '底层'),
  floor: r('Floor {n}', 'الدور {n}', 'Étage {n}', 'Planta {n}', 'Piso {n}', 'منزل {n}', '{n} 层'),
  basement: r('Basement {n}', 'البدروم {n}', 'Sous-sol {n}', 'Sótano {n}', 'Subsolo {n}', 'تہہ خانہ {n}', '地下 {n} 层'),
  open: r('Book or buy', 'احجز أو اشترِ', 'Réserver ou acheter', 'Reservar o comprar', 'Reservar ou comprar', 'بک کریں یا خریدیں', '预订或购买'),
  viewProject: r('View the whole project', 'عرض المشروع كاملاً', 'Voir tout le projet', 'Ver todo el proyecto', 'Ver o projeto completo', 'پورا منصوبہ دیکھیں', '查看整个项目'),
  notFound: r('Project not found', 'المشروع غير موجود', 'Projet introuvable', 'Proyecto no encontrado', 'Projeto não encontrado', 'منصوبہ نہیں ملا', '未找到项目'),
};

export const SECTION_NAMES: Record<Section, Row> = {
  sale: r('For sale', 'للبيع', 'À vendre', 'En venta', 'À venda', 'برائے فروخت', '出售'),
  rent: r('For rent', 'للإيجار', 'À louer', 'En alquiler', 'Para alugar', 'کرائے پر', '出租'),
  tokenized: r('Shares', 'حصص', 'Parts', 'Participaciones', 'Cotas', 'حصص', '份额'),
  hotel: r('Hotel stay', 'إقامة فندقية', 'Séjour hôtelier', 'Estancia hotelera', 'Estadia em hotel', 'ہوٹل قیام', '酒店住宿'),
  offplan: r('Off-plan', 'على الخريطة', 'Sur plan', 'Sobre plano', 'Na planta', 'آف پلان', '期房'),
  installment: r('Instalments', 'تقسيط', 'À tempérament', 'A plazos', 'Parcelado', 'اقساط', '分期'),
};

export const STATE_NAMES: Record<UnitStateName, Row> = {
  available: r('Available', 'متاحة', 'Disponible', 'Disponible', 'Disponível', 'دستیاب', '可售'),
  construction: r('Under construction', 'تحت الإنشاء', 'En construction', 'En construcción', 'Em construção', 'زیر تعمیر', '在建'),
  sold: r('Sold', 'مباعة', 'Vendu', 'Vendido', 'Vendida', 'فروخت شدہ', '已售'),
};
