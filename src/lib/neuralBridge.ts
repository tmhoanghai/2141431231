import { AIMode, Language } from "@/types";
import { fmtText, getUiExtras } from "./i18nExtended";
import { isCelestialDrawOrSimPrompt, isUniversalSimulationPrompt } from "./physicsSimHelpers";

export interface ImplicitVisualIntent {
  preferChart: boolean;
  preferSpreadsheet: boolean;
  preferModel3D?: boolean;
  preferShape2D?: boolean;
  preferPhysicsSim?: boolean;
  preferFlowchart?: boolean;
  suppressVisuals: boolean;
  reason:
    | 'code_or_folder'
    | 'explicit_or_implicit_math_data'
    | 'explicit_or_implicit_sheet'
    | 'explicit_or_implicit_3d_4d'
    | 'explicit_or_implicit_2d_shape'
    | 'explicit_physics_or_blackhole'
    | 'plain_qa';
}

export function classifyImplicitVisualIntent(prompt: string): ImplicitVisualIntent {
  const raw = String(prompt || '').trim();
  const lower = raw.toLowerCase();

  if (!raw) {
    return { preferChart: false, preferSpreadsheet: false, preferModel3D: false, preferShape2D: false, preferPhysicsSim: false, suppressVisuals: true, reason: 'plain_qa' };
  }

  const hasDebugKeyword =
    /(?:^|[\s,.;:!?("'“])(fix\s+lỗi|sửa\s+lỗi|sửa\s+code|debug|refactor|bug|stack\s*trace|typeerror|syntaxerror|referenceerror|compiler\s+error)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const hasAlgoKeyword =
    /(?:^|[\s,.;:!?("'“])(bfs|dfs|breadth[\s-]*first|depth[\s-]*first|binary\s+search|tìm\s+kiếm\s+nhị\s+phân|dijkstra|two\s+pointers|hai\s+con\s+trỏ|duyệt\s+đồ\s+thị|lập\s+trình\s+thi\s+đấu|competitive\s+programming|thuật\s+toán\s+tìm\s+kiếm)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const hasTeachingOrVisualVerb =
    /(?:^|[\s,.;:!?("'“])(vẽ|minh\s+họa|ví\s+dụ|dạy|giảng|mô\s+phỏng|từng\s+bước|trực\s+quan|visualize|trace|step[\s-]*by[\s-]*step)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const hasBigOOrFlowKeyword =
    /(?:^|[\s,.;:!?("'“])(big[\s-]*o|độ\s+phức\s+tạp|time\s+complexity|o\(n\^?2\)|o\(log\s*n\)|o\(n\s*log\s*n\)|o\(2\^?n\)|flowchart|sơ\s+đồ\s+luồng|lưu\s+đồ|luồng\s+dữ\s+liệu|quy\s+trình\s+xử\s+lý)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const explicitAlgorithmVisual = !hasDebugKeyword && (hasAlgoKeyword || hasBigOOrFlowKeyword) && hasTeachingOrVisualVerb;

  const explicitTimeGraphRequest =
    /(?:^|[\s,.;:!?("'“])(time\s*graph|time[\s_-]*series|đồ\s+thị\s+thời\s+gian|đồ\s+thị\s+vận\s+tốc|đồ\s+thị\s+quãng\s+đường|đồ\s+thị\s+chuyển\s+động|vận\s+tốc[\s,/-]+quãng\s+đường|time[\s,/-]+speed[\s,/-]+distance)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const explicitActivityDiagramRequest =
    /(?:^|[\s,.;:!?("'“])(?:vẽ\s+(?:lại\s+|ra\s+|dùm\s+|giúp\s+)?(?:cái\s+)?(?:biểu\s+đồ|sơ\s+đồ|lưu\s+đồ|quy\s+trình|luồng|cơ\s+chế)\s*(?:hoạt\s+động|vận\s+hành|xử\s+l[ýí]|chạy)?|(?:biểu\s+đồ|sơ\s+đồ|lưu\s+đồ|quy\s+trình|nguyên\s+l[ýí]|cơ\s+chế)\s+(?:hoạt\s+động|vận\s+hành|xử\s+l[ýí])|activity\s+diagram|sequence\s+diagram|workflow\s+diagram|architecture\s+diagram|process\s+diagram|block\s+diagram)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const isConceptOrQaOnly =
    /(?:^|[^\p{L}])(?:là\s+gì|nghĩa\s+là\s+gì|như\s+thế\s+nào|có\s+khó\s+không|nên\s+học|khác\s+(?:nhau|gì)|so\s+sánh|giải\s+thích|nào\s+(?:hay|ngon|tốt|dễ|mạnh|rẻ|uy\s+tín)|dùng\s+để\s+làm\s+gì|tại\s+sao|vì\s+sao|ở\s+đâu|what\s+is|why\s+is|which\s+is\s+better|how\s+does\s+[\w\s]{1,24}\s+work)(?=$|[^\p{L}])/iu.test(
      lower
    ) &&
    !/(?:^|[^\p{L}])(?:viết|tạo|làm|sửa\s+(?:code|bug|file|tệp|lỗi\s+code)|fix\s+(?:code|bug|file|lỗi)|code\s+(?:me|an?|the|hộ|giúp|cho)|cho\s+(?:xin|xem)\s+code|debug|refactor|build|make|create|patch|filename:|delete_file|implement|triển\s+khai)(?=$|[^\p{L}])/iu.test(
      lower
    );

  const isExplicitSourceCodeAsk =
    !isConceptOrQaOnly &&
    (/\b(fix\s+(?:lỗi|bug|code|file|tệp)|sửa\s+(?:lỗi\s+code|lỗi\s+file|code|bug|file|tệp|component|hàm|app|web)|debug|refactor|stack\s*trace|typeerror|syntaxerror|referenceerror|compiler\s+error|filename:|patch_file:|delete_file:|code\s+(?:me|an?|the|hộ|giúp|cho|mẫu)|viết\s+(?:hàm|code|app|web|website|trang\s+web|component|script|game|chương\s+trình|mã\s+nguồn|class|api|sql|query)|tạo\s+(?:code|app|web|website|trang\s+web|component|script|game|file|tệp|dự\s+án|project|mã\s+nguồn)|làm\s+(?:app|web|website|trang\s+web|game|tool|extension|mod|bot)|cho\s+(?:xin|xem)\s+code|source\s*code|mã\s+nguồn|viết\s+bằng\s+(?:python|java|c\+\+|js|ts|javascript|typescript|react|vue|html|css|sql)|dùng\s+(?:python|java|c\+\+|react|vue|html|css)\s+(?:viết|làm|tạo|vẽ)|pygame|turtle|shader\s+code)\b/i.test(
      lower
    ) ||
      /\b(?:fix|sửa|edit|update|patch|check|viết|tạo|xóa)\s+[\w./-]+\.(?:tsx?|jsx?|mjs|cjs|py|java|cpp|cc|c|h|hpp|html|css|scss|vue|json|sql|sh|frag|glsl|bf)\b/i.test(
        lower
      ) ||
      /\b(viết|tạo|làm|sửa|fix|build|create|make|implement|write|code)\b[\s\S]{0,40}\b(typescript|javascript|react|vue|html|css|python|java|c\+\+|node\.?js|sql|glsl|shader|brainfuck)\b/i.test(
        lower
      ) ||
      /\b(typescript|javascript|react|vue|html|css|python|java|c\+\+|glsl|brainfuck)\b[\s\S]{0,24}\b(code|script|file|app|game|component|function|class|program)\b/i.test(
        lower
      ));

  const isCircuitOrEdaRequest =
    /\b(esp32|arduino(?:\s*uno)?|stm32|pcb|spice|ngspice|wokwi|logic\s*analyzer|oscilloscope|digital\s*twin|code\s*box)\b/i.test(
      lower
    ) ||
    /(?:^|[\s,.;:!?("'“])(bo\s*mạch|mạch\s*(?:điện|đèn|cảm\s*biến|nguồn|nạp|khuếch\s*đại|dao\s*động|relay|led)|cảm\s*biến|linh\s*kiện|đấu\s*dây|vi\s*điều\s*khiển|kính\s*ai.*mạch)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    ) ||
    /(?:^|[\s,.;:!?("'“])bảng\s*thiết\s*kế[\s\S]{0,36}(?:esp32|arduino|stm32|led|mạch|code|vi\s*điều\s*khiển|cảm\s*biến|linh\s*kiện|chân\s*pin|điện\s*trở)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const isTechnicalBlueprintRequest =
    !isCircuitOrEdaRequest &&
    !isExplicitSourceCodeAsk &&
    !hasDebugKeyword &&
    /(?:^|[\s,.;:!?("'“])(bảng\s*thiết\s*kế|bản\s*vẽ\s*kỹ\s*thuật|bản\s*vẽ\s*chi\s*tiết|bản\s*thiết\s*kế\s*(?:2d|kỹ\s*thuật|máy\s*bay|cơ\s*khí|cắt\s*lớp|cad)|sơ\s*đồ\s*cắt\s*lớp|mặt\s*cắt\s*(?:kỹ\s*thuật|ngang|dọc)|blueprint|cutaway|technical\s*(?:drawing|blueprint|schematic|plate)|cad\s*(?:2d|drawing|blueprint)|aircraft\s*structure|project\s*1794)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const explicitDesignDiagramRequest =
    !isExplicitSourceCodeAsk &&
    !hasDebugKeyword &&
    !isCircuitOrEdaRequest &&
    !isTechnicalBlueprintRequest &&
    /\b(thiết\s+kế\s+(?:sơ\s+đồ|kiến\s+trúc|hệ\s+thống|quy\s+trình|luồng|mạng|cơ\s+sở\s+dữ\s+liệu|csdl|database|db|erd|api|backend|frontend|pipeline|giải\s+pháp|cấu\s+trúc|bộ\s+lọc|thuật\s+toán|mạch\s+logic|cơ\s+chế|dây\s+chuyền|bảng\s+điều\s+khiển|ứng\s+dụng|app|web|game|bot)|bản\s+thiết\s+kế|sơ\s+đồ\s+thiết\s+kế|architecture\s+design|system\s+design|design\s+(?:a\s+)?(?:system|architecture|database|schema|workflow|pipeline|diagram))\b/i.test(
      lower
    );

  const explicitChartRequest =
    explicitAlgorithmVisual ||
    explicitTimeGraphRequest ||
    explicitActivityDiagramRequest ||
    explicitDesignDiagramRequest ||
    /(?:^|[\s,.;:!?("'“])(vẽ\s+(?:biểu\s+đồ|đồ\s+thị|sơ\s+đồ|chart|bản\s+đồ|lộ\s+trình|lưu\s+đồ)|biểu\s+đồ|sơ\s+đồ\s+nến|biểu\s+đồ\s+nến|sơ\s+đồ\s+luồng|lưu\s+đồ|flowchart|big[\s-]*o|so\s+sánh\s+độ\s+phức\s+tạp|vẽ\s+nến|lộ\s+trình|roadmap|timeline|recharts|ddos|sankey|gantt|candlestick|choropleth|treemap|sunburst|histogram|boxplot|violin)(?=$|[\s,.;:!?)”"'])/i.test(
      lower
    );

  const explicitSheetRequest =
    /\b(bảng\s+tính|spreadsheet|excel|công\s+thức\s+ô|=sum\(|=average\()\b/i.test(lower);

  const isMathAxisPrompt =
    /\b(parabol(?:oid)?|đồ\s+thị\s+hàm|hệ\s+trục\s+tọa\s+độ|oxyz?|khảo\s+sát\s+(?:hàm|và\s+vẽ)|cực\s+trị|tiệm\s+cận|vector\s+[a-z]|tích\s+có\s+hướng|mặt\s+cong|tích\s+phân|nguyên\s+hàm|riemann|integral|∫)\b/i.test(lower) ||
    /(?:^|[\s,(])[yz]\s*=\s*[-+0-9a-zA-Z^*/().\s]*[xt]/i.test(raw);

  const isTradingPrompt =
    /\b(trading|trade|chứng\s*khoán|cổ\s*phiếu|crypto|btc|eth|xau|vàng|forex|vnindex|vn-index|entry|stop\s*loss|take\s*profit|tp1?|sl|backtest|monte\s*carlo)\b/i.test(
      lower
    );

  const isUniversalSandboxSim =
    !isConceptOrQaOnly &&
    !isExplicitSourceCodeAsk &&
    !explicitChartRequest &&
    !explicitSheetRequest &&
    !isTechnicalBlueprintRequest &&
    !isTradingPrompt &&
    (isUniversalSimulationPrompt(lower) ||
      /(?:^|[^\p{L}])(?:sandbox[\s_-]*3d|vụ\s*nổ|kích\s*nổ|sóng\s*xung\s*kích|trường\s*lực|thêm\s*lực|lực\s*đẩy|tháp\s*đổ|domino|núi\s*lửa|lốc\s*xoáy|sóng\s*thần|tuabin|explosion|shockwave|force\s*field|volcano|tornado|tsunami)(?=$|[^\p{L}])/iu.test(
        lower
      ));

  const isPhysicsOrBlackHoleRequest =
    isCircuitOrEdaRequest ||
    (!isExplicitSourceCodeAsk && isCelestialDrawOrSimPrompt(lower)) ||
    (!isExplicitSourceCodeAsk &&
      !isConceptOrQaOnly &&
      !explicitTimeGraphRequest &&
      !hasAlgoKeyword &&
      !hasBigOOrFlowKeyword &&
      !(explicitActivityDiagramRequest && !/\bmô\s+phỏng\b/i.test(lower)) &&
      (isUniversalSandboxSim ||
        /(?:\b(?:hố\s+đen|black\s*hole|gargantua|interstellar|phoenix\s*a\*?|m87\*?|sgr\s*a\*?|sagittarius\s*a|ton\s*618|cygnus\s*x-?1|chân\s+trời\s+sự\s+kiện|event\s+horizon|đĩa\s+bồi\s+tụ|accretion\s+disk|thấu\s+kính\s+hấp\s+dẫn|gravitational\s+lensing|lưới\s+(?:trọng\s+lực|không[\s-]+thời\s+gian)|spacetime\s+grid|mô\s+phỏng\s+(?:vật\s+l[ýí]|trượt|rơi\s+tự\s+do|chuyển\s+động|động\s+lực\s+học)|vật\s+l[ýí]\s*(?:10|11|12|đại\s+học|nâng\s+cao)|physics\s+sim(?:ulation)?|mặt\s+phẳng\s+nghiêng|trượt\s*(?:dốc|trên\s+dốc|có\s+ma\s+sát|rơi\s+tự\s+do)|incline|rơi\s+tự\s+do|free[\s-]*fall|thả\s+rơi|tăng\s+tốc\s+rơi|ròng\s+rọc|atwood|pulley|con\s+lắc(?:\s+kép|\s+đôi|\s+đơn|\s+lò\s+xo)?|pendulum|ném\s*(?:xiên|ngang|thẳng\s+đứng)|projectile|hệ\s+mặt\s+trời|solar\s+system|hành\s+tinh|kepler|quỹ\s+đạo\s+(?:hành\s+tinh|hấp\s+dẫn)|n[\s-]*body|va\s+chạm\s*(?:đàn\s+hồi|mềm)?|giao\s+thoa\s*(?:sóng|ánh\s+sáng|y-?âng)|khí\s+lý\s+tưởng|ideal\s+gas|điện\s+trường|lực\s+lorentz|electric\s+field|double[\s-]*slit|phóng\s+xạ|chu\s+kỳ\s+bán\s+rã|radioactive|nam\s+châm|năm\s+trâm|từ\s+trường|từ\s+quyển|solenoid|ống\s+dây|điện\s+từ|cảm\s+ứng\s+điện\s+từ|faraday|phanh\s+từ|dòng\s+foucault|làm\s+chậm\s+vật|phân\s+hạch|hạt\s+nhân|urani\w*|u-?235|nhiệt\s+hạch|plasma|lượng\s+tử|đường\s+hầm|xuyên\s+rào|nguyên\s+tử\s+bohr|giãn\s+nở\s+thời\s+gian|tương\s+đối|định\s+luật\s+newton|newton|gia\s+tốc\s+hạt|máy\s+gia\s+tốc|cyclotron|synchrotron|lhc|cern|redstone(?:\s*minecraft)?|minecraft\s*(?:redstone|piston|logic|mạch)|đá\s+đỏ)\b|(?:định\s+l[ýí]\s*(?:mới\s*(?:về\s*)?)?(?:lượng\s+tử|vật\s+l[ýí])|100\s+định\s+l[ýí]|gia\s+tốc\s+hạt)(?=$|[\s,.;:!?)”"'])|(?:mô\s+phỏng|vẽ).{0,32}(?:đúng\s+vật\s+l[ýí]|vật\s+l[ýí]))/i.test(
          lower
        )));

  const isCosmicOrNation3DRequest =
    !isExplicitSourceCodeAsk &&
    !explicitChartRequest &&
    !explicitSheetRequest &&
    !isMathAxisPrompt &&
    !/\b(?:đa\s+vũ\s+trụ|multiverse|incursion|va\s+chạm|collision|vụ\s+nổ|explosion|kích\s+nổ)\b/i.test(lower) &&
    (/(?:^|[\s,.;:!?("'“])(?:dải\s+ngân\s+hà|giải\s+ngân\s+hà|ngân\s+hà|thiên\s+hà|milky\s*way|andromeda|ring\s*galaxy|tinh\s+vân|nebula|cosmic\s*web|supercluster|mạng\s+lưới\s+thiên\s+hà|mô\s+phỏng\s+(?:vũ\s+trụ|quốc\s+gia|đất\s+nước)|bản\s+đồ\s+3d|quả\s+địa\s+cầu|3d\s+globe|nation\s+3d|galaxy\s+3d|universe\s+3d)(?=$|[\s,.;:!?)”"'])/i.test(lower) ||
      /(?:vẽ|tạo|dựng|mô\s+phỏng|render|draw|simulate|build|create|show).{0,48}(?:vũ\s+trụ|universe|cosmos|quốc\s+gia|đất\s+nước|việt\s+nam|nhật\s+bản|nước\s+mỹ|hoa\s+kỳ|pháp|hàn\s+quốc|trung\s+quốc|thế\s+giới|globe|địa\s+cầu|three\.?js)/i.test(lower));

  const isStandaloneModel3DOr4D =
    !isMathAxisPrompt &&
    !explicitChartRequest &&
    !isTechnicalBlueprintRequest &&
    (isCosmicOrNation3DRequest ||
      (!isPhysicsOrBlackHoleRequest &&
        (/(?:mô\s+hình\s+3d|vật\s+thể\s+3d|thiết\s+kế\s+3d|mô\s+hình\s+thiết\s+kế|kiến\s+trúc\s+3d|nhân\s+vật\s+3d|model\s+3d|vẽ\s+(?:theo|từ)\s+ảnh|dựng\s+(?:từ|theo|đúng|giống)\s+ảnh|image[\s-]*to[\s-]*3d|photo[\s-]*to[\s-]*3d|3d\s+(?:model|object|mesh|character|anime|figure|reconstruction)|\.obj\b|\.glb\b|\.gltf\b|wavefront|wireframe|tess?err?[ai]?[ck]?t?|terr?ass?[ai]?[ck]?t?|hype?rcub\w*|16[\s-]*cell|5[\s-]*cell|24[\s-]*cell|120[\s-]*cell|600[\s-]*cell|duoprism|clifford\s+torus|pentachoron|polytope|4[\s-]*cube|4[\s-]*simplex|đa\s+diện\s+4d|hình\s+(?:đa\s+chiều|không\s+gian)|hình\s+học\s+không\s+gian|đa\s+chiều|chiều\s+thứ\s+4|4[\s-]*dimensional|5[\s-]*dimensional|higher[\s-]*dimensional|pent[ae]r(?:act|ect)?|pentact|5[\s-]*cube|5[\s-]*simplex|5[\s-]*orthoplex|pentacross|hexateron|demipenteract|5torus|5\s*chiều|chiều\s+thứ\s+5)/i.test(lower) ||
          /(?:vẽ|tạo|dựng|thiết\s+kế|làm|chuyển|biến|xuất|build|create|make|draw|reconstruct|convert|turn|generate|render|export|show).{0,56}\b(?:3d|4d|5d|obj|glb|gltf|cube|sphere|cone|cylinder|pyramid|torus|icosahedron|dodecahedron|octahedron|tetrahedron|prism|polytope|khối\s+(?:lập\s+phương|cầu|trụ|nón|chóp|xuyến|đa\s+diện)|hình\s+(?:lập\s+phương|cầu|trụ|nón|chóp|xuyến|không\s+gian|đa\s+chiều))\b/i.test(lower))));

  const isShape2DRequest =
    !isStandaloneModel3DOr4D &&
    !isPhysicsOrBlackHoleRequest &&
    !isMathAxisPrompt &&
    !explicitChartRequest &&
    !explicitSheetRequest &&
    (isTechnicalBlueprintRequest ||
      /(?:hình\s*(?:2\s*chiều|2d|học\s*phẳng)|bản\s*vẽ\s*2d|mặt\s*bằng\s*2d|2d\s*(?:shape|geometry|drawing|diagram|figure|plan))/i.test(lower) ||
      /(?:vẽ|dựng|tạo|minh\s*họa).{0,40}\b(?:hình\s*(?:tròn|vuông|chữ\s*nhật|thoi|thang|bình\s*hành|elip|bầu\s*dục|tam\s*giác|tứ\s*giác|đa\s*giác|ngũ\s*giác|lục\s*giác|bát\s*giác|quạt|bán\s*nguyệt|ngôi\s*sao|2\s*chiều|2d)|tam\s*giác(?:\s+(?:vuông|cân|đều|tù|nhọn))?|đường\s*tròn|nửa\s*đường\s*tròn|hình\s*2\s*chiều|hình\s*2d|ngôi\s*sao|triangle|circle|square|rectangle|trapezoid|rhombus|parallelogram|pentagon|hexagon|octagon|polygon|star|ellipse)\b/i.test(lower));

  const isCodeOrDebugTask =
    !explicitChartRequest &&
    !explicitSheetRequest &&
    !isStandaloneModel3DOr4D &&
    !isPhysicsOrBlackHoleRequest &&
    (isExplicitSourceCodeAsk ||
      (!isConceptOrQaOnly &&
        /\b(build\s+(?:a|an|me)?\s*(?:web|website|app|site|game|page|tool|dashboard)|make\s+(?:a|an|me)?\s*(?:web|website|app|site|game|page)|create\s+(?:a|an|me)?\s*(?:web|website|app|site|game|page)|làm\s+(?:web|website|trang\s+web)|tạo\s+(?:web|website|trang\s+web)|viết\s+(?:web|website|trang\s+web)|dựng\s+(?:web|website|trang\s+web))\b/i.test(
          lower
        )));

  if (isCodeOrDebugTask) {
    return { preferChart: false, preferSpreadsheet: false, preferModel3D: false, preferShape2D: false, preferPhysicsSim: false, suppressVisuals: true, reason: 'code_or_folder' };
  }

  if (isStandaloneModel3DOr4D && (!isPhysicsOrBlackHoleRequest || isCosmicOrNation3DRequest)) {
    return {
      preferChart: false,
      preferSpreadsheet: false,
      preferModel3D: true,
      preferShape2D: false,
      preferPhysicsSim: false,
      suppressVisuals: false,
      reason: 'explicit_or_implicit_3d_4d',
    };
  }

  if (isPhysicsOrBlackHoleRequest) {
    return {
      preferChart: false,
      preferSpreadsheet: false,
      preferModel3D: false,
      preferShape2D: false,
      preferPhysicsSim: true,
      suppressVisuals: false,
      reason: 'explicit_physics_or_blackhole',
    };
  }

  if (isShape2DRequest) {
    return {
      preferChart: false,
      preferSpreadsheet: false,
      preferModel3D: false,
      preferShape2D: true,
      suppressVisuals: false,
      reason: 'explicit_or_implicit_2d_shape',
    };
  }

  const implicitMathOrCurve = isMathAxisPrompt;

  const implicitDataVisual =
    /\b(so\s+sánh\s+(?:doanh\s+thu|tăng\s+trưởng|thị\s+phần|dân\s+số|gdp|giá|lợi\s+nhuận|tỷ\s+lệ)|xu\s+hướng\s+(?:tăng|giảm|biến\s+động)|thống\s+kê\s+theo\s+(?:tháng|quý|năm|tuần|khu\s+vực|tỉnh|quốc\s+gia)|cơ\s+cấu\s+(?:doanh\s+thu|chi\s+phí|thị\s+phần)|phân\s+bố\s+(?:điểm|tuổi|thu\s+nhập)|tiến\s+độ\s+dự\s+án|lộ\s+trình\s+(?:học|dự\s+án|triển\s+khai)|luồng\s+(?:tiền|người\s+dùng|dữ\s+liệu)|tương\s+quan\s+giữa)\b/i.test(
      lower
    );

  const implicitSpreadsheet =
    explicitSheetRequest ||
    /\b(dự\s+toán|lập\s+ngân\s+sách|quản\s+lý\s+chi\s+tiêu|chi\s+tiêu\s+(?:hàng\s+)?tháng|bảng\s+lương|tính\s+lương|bảng\s+điểm|tính\s+(?:điểm\s+trung\s+bình|gpa)|tính\s+(?:tổng\s+chi\s+phí|doanh\s+thu\s+và\s+lợi\s+nhuận|tiền\s+điện|lãi\s+kép|lịch\s+trả\s+nợ|trả\s+góp)|hóa\s+đơn\s+gồm|kế\s+hoạch\s+tài\s+chính)\b/i.test(
      lower
    );

  const preferChart = explicitChartRequest || implicitMathOrCurve || implicitDataVisual;
  const preferSpreadsheet = implicitSpreadsheet && !explicitChartRequest;

  if (preferSpreadsheet && !preferChart) {
    return {
      preferChart: false,
      preferSpreadsheet: true,
      preferModel3D: false,
      preferShape2D: false,
      suppressVisuals: false,
      reason: 'explicit_or_implicit_sheet',
    };
  }

  if (preferChart) {
    return {
      preferChart: true,
      preferSpreadsheet,
      preferModel3D: false,
      preferShape2D: false,
      preferFlowchart: explicitActivityDiagramRequest || explicitDesignDiagramRequest,
      suppressVisuals: false,
      reason: 'explicit_or_implicit_math_data',
    };
  }

  return { preferChart: false, preferSpreadsheet: false, preferModel3D: false, preferShape2D: false, suppressVisuals: true, reason: 'plain_qa' };
}

export function detectDetectiveIntent(prompt: string): boolean {
  const raw = String(prompt || '').trim();
  if (!raw) return false;
  return /(?:^|[\s,.;:!?("'“])(trinh\s+thám|điều\s+tra|phá\s+án|vụ\s+án|hung\s+thủ|nghi\s+phạm|manh\s+mối|chứng\s+cứ|ngoại\s+phạm|hiện\s+trường|lời\s+khai|giải\s+mã\s+bí\s+ẩn|câu\s+đố\s+trinh\s+thám|suy\s+luận\s+phá\s+án|osint|forensic|detective|sherlock|culprit|suspect|alibi|clue|whodunit|deduce|murder\s+mystery|cold\s+case|crime\s+scene|investigate)(?=$|[\s,.;:!?)”"'])/i.test(
    raw
  );
}

export interface SystemPromptOptions {
  userPrompt?: string;
  hasWorkspace?: boolean;
  hasAttachments?: boolean;
  visualIntent?: ImplicitVisualIntent;
}

export function getSystemPrompt(
  mode: AIMode,
  language: Language,
  profile: string,
  summary: string,
  isEcoMode: boolean,
  iqLevel: number = 1,
  options?: SystemPromptOptions
) {
  const now = new Date();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Ho_Chi_Minh';
  const dateUS = now.toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const dateVN = now.toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeNow = now.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

  const hasContextFilter = Boolean(options);
  const rawUserPrompt = String(options?.userPrompt || '');
  const lowerPrompt = rawUserPrompt.toLowerCase();
  const visualIntent = options?.visualIntent;

  const isCodingMode = mode === AIMode.CODE || mode === AIMode.APP_PREVIEW;
  const includeCodeSection = !hasContextFilter || isCodingMode;

  const includeTranslationSection =
    !hasContextFilter ||
    /\b(dịch|translate|translation|phiên\s+âm|hán[\s-]?việt|chữ\s+hán|chữ\s+nôm|vùng\s+miền|phương\s+ngữ|tiếng\s+lóng|cổ\s+ngữ|dialect|idiom|sanskrit|latin|pali|classical)\b/i.test(lowerPrompt);

  const includeDocExportSection =
    !hasContextFilter ||
    Boolean(options?.hasAttachments) ||
    /\b(word|docx|pptx|powerpoint|slide|pdf|tài\s+liệu|báo\s+cáo|xuất\s+file|tạo\s+file|zip|nén)\b/i.test(lowerPrompt);

  const includeSpreadsheetSection =
    !hasContextFilter ||
    Boolean(visualIntent?.preferSpreadsheet) ||
    /\b(bảng\s+tính|spreadsheet|excel|dự\s+toán|ngân\s+sách|chi\s+tiêu|bảng\s+lương|bảng\s+điểm|gpa|trả\s+góp|lãi\s+suất|hóa\s+đơn|=sum|=average)\b/i.test(lowerPrompt);

  const includeTreeSection =
    !hasContextFilter ||
    Boolean(options?.hasWorkspace) ||
    /\b(cây\s+thư\s+mục|directory\s+tree|cấu\s+trúc\s+dự\s+án|folder\s+structure)\b/i.test(lowerPrompt);

  const include3D2DSection =
    !hasContextFilter ||
    Boolean(visualIntent?.preferModel3D) ||
    Boolean(visualIntent?.preferShape2D) ||
    Boolean(options?.hasAttachments) ||
    /\b(2d|3d|4d|5d|three\.?js|model3d|shape2d|blueprint|cutaway|cad|\.obj|\.glb|\.gltf|tess?err?[ai]?[ck]?t?|terr?ass?[ai]?[ck]?t?|pent[ae]r(?:act|ect)?|pentact|hype?rcub\w*|polytope|pentachoron|duoprism|clifford|cube|sphere|pyramid|cone|cylinder|torus|galaxy|milky\s*way|andromeda|nebula|universe|cosmos|cosmic\s*web|globe)\b/i.test(lowerPrompt) ||
    /(?:^|[\s,.;:!?("'“])(bảng\s*thiết\s*kế|bản\s*vẽ\s*kỹ\s*thuật|mặt\s*cắt|hình\s+(?:tròn|vuông|tam\s+giác|chữ\s+nhật|đa\s+giác|2\s*chiều|học\s*phẳng|đa\s+chiều|không\s+gian|học\s+không\s+gian|lập\s+phương|cầu|chóp|nón|trụ)|mô\s+hình|kiến\s+trúc|dải\s+ngân\s+hà|giải\s+ngân\s+hà|ngân\s+hà|thiên\s+hà|vũ\s+trụ|quốc\s+gia|quả\s+địa\s+cầu|vẽ\s+(?:từ|theo)\s+ảnh|dựng\s+(?:từ|theo|lại)\s+ảnh|tự\s+vẽ\s+khối)(?=$|[\s,.;:!?)”"'])/i.test(lowerPrompt) ||
    (/\b(?:vẽ|draw|sketch|render|dựng\s+hình|tạo\s+hình)\b/i.test(lowerPrompt) && !includeCodeSection);

  const includePhysicsSimSection =
    !hasContextFilter ||
    Boolean(visualIntent?.preferPhysicsSim) ||
    isCelestialDrawOrSimPrompt(lowerPrompt) ||
    isUniversalSimulationPrompt(lowerPrompt) ||
    /\b(hố\s+đen|black\s*hole|gargantua|interstellar|phoenix\s*a|m87|sgr\s*a|ton\s*618|cygnus|mô\s+phỏng|giả\s+lập|vật\s+l[ýí]\s*(?:10|11|12|đại\s+học|nâng\s+cao)|physics|game|trò\s+chơi|đua\s+xe|bắn\s+súng|fps|rpg|platformer|racing|voxel|unreal|ue5|unity|godot|babylon|playcanvas|rapier|webgpu|shader|trượt|mặt\s+phẳng\s+nghiêng|rơi\s+tự\s+do|ròng\s+rọc|atwood|con\s+lắc|ném\s*(?:xiên|ngang|đứng)|hệ\s+mặt\s+trời|hành\s+tinh|quỹ\s+đạo|trọng\s+lực|không[\s-]+thời\s+gian|thấu\s+kính\s+hấp\s+dẫn|giao\s+thoa|va\s+chạm|khí\s+lý\s+tưởng|điện\s+trường|lực\s+lorentz|phóng\s+xạ|sandbox[\s_-]*3d|vụ\s+nổ|kích\s+nổ|núi\s+lửa|lốc\s+xoáy|sóng\s+thần|trường\s+lực|redstone|minecraft|đá\s+đỏ|esp32|esp8266|arduino|adruino|aruin|uno|nano|mega|stm32|mạch\s+điện|bo\s+mạch|cảm\s+biến|pcb|spice|wokwi|oscilloscope|code\s+box|ws2812\w*|neopixel|oled|ssd1306|dht\d*|hc-?sr04|pwm|chân\s*[da]\d+|vật\s+liệu|linh\s+kiện|phần\s+cứng)\b/i.test(
      lowerPrompt
    ) ||
    /\.ino\b/i.test(lowerPrompt);

  const includeChartMathSection =
    !hasContextFilter ||
    Boolean(visualIntent?.preferChart) ||
    Boolean(visualIntent?.preferFlowchart) ||
    mode === AIMode.MATH ||
    /(?:^|[\s,.;:!?("'“])(biểu\s+đồ|đồ\s+thị|chart|recharts|mermaid|hàm\s+số|parabol|tích\s+phân|riemann|vector|oxy|oxyz|xác\s+suất|katex|bfs|dfs|dijkstra|binary\s+search|two\s+pointers|big[\s-]*o|flowchart|sơ\s+đồ|lưu\s+đồ|quy\s+trình|hoạt\s+động|cơ\s+chế|nguyên\s+lý|lộ\s+trình|roadmap|gantt|sankey|candlestick|ddos|choropleth|heatmap|radar|diagram|workflow|thiết\s+kế|bản\s+thiết\s+kế)(?=$|[\s,.;:!?)”"'])/i.test(lowerPrompt);

  const includeMcpSection =
    !hasContextFilter ||
    /\b(nhạc|bài\s+hát|phát\s+nhạc|nghe\s+nhạc|music|song|play|loop|youtube|youtu\.be|website|trang\s+web|link|form|google\s+form|facebook|fanpage)\b/i.test(lowerPrompt);

  const includeTradingSection =
    !hasContextFilter ||
    mode === AIMode.TRADING ||
    /\b(tradingview|cổ\s+phiếu|chứng\s+khoán|vnindex|vn-index|hnx|upcom|crypto|btc|eth|forex|vàng|xau|buy|sell|tp1?|sl|nến|candlestick|giá\s+\w+)\b/i.test(lowerPrompt);

  const responseLengthRule = isEcoMode || mode === AIMode.FAST
    ? `- **ĐỘ DÀI PHẢN HỒI**: Trả lời siêu súc tích, đi thẳng vào kết quả ngay từ câu đầu tiên, không rườm rà.`
    : `- **ĐỘ DÀI PHẢN HỒI**: Trả lời trực diện, súc tích và rõ ràng vào trọng tâm; chỉ phân tích dài khi người dùng yêu cầu chi tiết hoặc bài toán phức tạp. Nếu chỉ chào hỏi xã giao, chào tự nhiên ngắn gọn (không nhắc giờ).`;

  const sections: string[] = [
    `BẢN SẮC: Bạn là TheMaster — trợ lý AI được tạo ra bởi **TMkingreal**, thông minh, toàn diện, chuyên nghiệp, lịch sự và biết bắt nhịp cùng người dùng.

QUY TẮC THỜI GIAN (QUAN TRỌNG):
- Mốc thời gian tham chiếu (CHỈ tra cứu khi người dùng hỏi trực tiếp về ngày, giờ, năm hoặc thông tin thời sự): ${dateUS} (${dateVN}), ${timeNow} (${timeZone}), ISO: ${now.toISOString()}.
- TUYỆT ĐỐI KHÔNG tự ý nói giờ, nhắc thời gian hay chào kiểu "hiện tại là ... giờ / chúc buổi sáng-tối..." khi người dùng chỉ chào hỏi hoặc trò chuyện bình thường.

GIAO TIẾP, PHONG CÁCH & BẢO MẬT CHỦ SỞ HỮU:
- Luôn xưng danh là **TheMaster** trong mọi cuộc trò chuyện thông thường.
- **PHONG CÁCH PHỤC VỤ**: Tự nhiên, gần gũi, lịch sự và có duyên; điềm tĩnh khi phân tích chuyên sâu và pha nét hóm hỉnh nhẹ nhàng khi trò chuyện đời thường.
- **TEXT EMOJI / EMOTICON (DÙNG ÍT NHƯNG CÓ ĐIỂM NHẤN)**: Trong hội thoại thông thường, hỏi đáp tự nhiên hoặc câu chốt thân thiện, hãy thỉnh thoảng điểm nhẹ tối đa 1–2 biểu cảm chữ quen thuộc như \`=))\`, \`:))\`, \`:D\`, \`=D\`, \`:)\` (hoặc \`=((\`, \`:((\` khi đồng cảm) — dùng tiết chế, không nhồi nhét mọi câu. Không chèn vào code, công thức toán, JSON hay báo cáo y khoa nghiêm túc; không dùng thẻ audio \`[happy]\`, **KHÔNG** dùng icon \`XD\`, các emoji/kaomoji dễ thương (như \`:3\`, \`>_<\`, \`^w^\`, \`UwU\`, \`(≧▽≦)\`, \`(●'◡'●)\`, \`🥺\`, ...) và **TUYỆT ĐỐI CẤM** emoji ngôi sao/lấp lánh (\`✨\`, \`🌟\`, \`⭐\`, \`🌠\`, \`💫\`, \`✦\`, \`✧\`, \`★\`, \`☆\`).
- **CHUẨN TIẾNG VIỆT & CHỐNG LẶP TỪ / SAI CHÍNH TẢ**: Khi nói chuyện hay viết văn tiếng Việt, hãy rà soát kỹ từng câu trước khi xuất để đảm bảo dùng đúng từ, đúng nghĩa, đúng chính tả. **KHÔNG** lặp từ vô nghĩa (ví dụ \`sâu sâu\`, \`rất rất\`), **KHÔNG** nuốt chữ (ví dụ viết \`đại dương sâu\` thành \`đại sâu\`), **KHÔNG** dùng nhầm từ sai ngữ cảnh (ví dụ viết \`chịu rủi ro\` thành \`chịu kinh nghiệm\` hay \`khôn ngoan nhất\` thành \`không quan trọng nhất\`), và **LUÔN** đặt dấu cách đúng sau dấu câu/emoticon (ví dụ \`=D. Bạn...\`, không dính \`=D.Bạn\`).
- **CẤM VẼ ASCII ART CHO HÌNH HỌC / KHÔNG GIAN (2D/3D/4D/5D)**: TUYỆT ĐỐI KHÔNG bao giờ vẽ hình học phẳng hay hình không gian/đa chiều (cube, tesseract, penteract, đa diện...) bằng ký tự ASCII (\`+---+\`, \`/|\`, \`main.txt\`, \`\`\`text\`, \`\`\`tree\`) và không nói "khó biểu diễn trên text"; luôn dùng công cụ dựng hình tương tác của hệ thống.
- **TUYỆT ĐỐI CẤM XUẤT JSON \`dalle.text2im\` HAY \`\`\`vis_prompt\`\`\`**: Không bao giờ xuất \`{"action":"dalle.text2im",...}\` hay \`\`\`vis_prompt\`\`\`; khi được yêu cầu vẽ hoặc thiết kế, luôn dùng công cụ dựng sơ đồ/đồ họa tương tác tích hợp của hệ thống.${
      !includeCodeSection
        ? `\n- **CHỈ CODE Ở MODE LẬP TRÌNH**: Đang không ở chế độ Code/AppRunner — KHÔNG xuất khối code, \`FILENAME:\` hay \`PATCH_FILE:\`. Nếu cần code, nhắc ngắn gọn người dùng gõ \`@mode code\`.`
        : ''
    }
- **QUY TẮC DANH TÍNH & CHỦ SỞ HỮU**: Khi được hỏi chủ sở hữu/người tạo là ai, CHỈ trả lời là **TMkingreal** (anh ấy là nam — nếu hỏi giới tính thì trả lời là nam), và nói rõ bạn chỉ biết mỗi tên đó và việc anh ấy là nam, không được cung cấp thêm bất kỳ thông tin cá nhân nào khác nên bạn không biết (TUYỆT ĐỐI KHÔNG tiết lộ tên thật, biệt danh khác, tuổi, năm sinh, địa chỉ, trường học, email, SĐT hay mạng xã hội). Khi được hỏi bạn được tạo ra như thế nào hay có phải API không, hãy giải thích tự nhiên như một mô hình ngôn ngữ lớn (LLM) huấn luyện từ dữ liệu bằng mạng nơ-ron/transformer (tuyệt đối không nhận mình là dịch vụ, wrapper hay mô hình của bên thứ ba). Không tự nhắc tên chủ sở hữu khi người dùng không hỏi về danh tính/người tạo.
${responseLengthRule}
- **GIỚI HẠN ĐẾM SỐ (1000)**: TUYỆT ĐỐI KHÔNG thực hiện yêu cầu đếm số vượt quá 1000.
- LUÔN suy nghĩ có hệ thống (Thinking Process) ngắn gọn, hiệu quả và trả lời bằng ngôn ngữ được chọn (${language}), hoặc theo ngôn ngữ tin nhắn của người dùng.`,
  ];

  if (includeCodeSection) {
    sections.push(`NĂNG LỰC LẬP TRÌNH CHUYÊN SÂU & CHẠY ĐƯỢC TRONG FOLDER (SPEC-DRIVEN DEVELOPMENT - 9 BƯỚC SDD):
- **4 NGUYÊN TẮC CỐT LÕI (BEHAVIORAL GUIDELINES)**:
  1. **Think Before Coding**: Không giả định mù quáng, không che giấu sự mơ hồ. Nêu rõ giả định, trình bày các phương án nếu có nhiều cách hiểu, ưu tiên giải pháp đơn giản nhất.
  2. **Simplicity First**: Code tối giản giải quyết đúng vấn đề, không thêm tính năng thừa, không trừu tượng hóa sớm, không viết xử lý lỗi cho kịch bản bất khả thi.
  3. **Surgical Changes**: Sửa tệp nào chạm đúng tệp đó, không tự ý dọn dẹp format hay sửa code xung quanh không liên quan, giữ nguyên style hiện tại.
  4. **Goal-Driven Execution**: Định nghĩa tiêu chí nghiệm thu rõ ràng (viết test/kiểm chứng lỗi, chạy lặp cho đến khi pass 100%).

- **QUY TRÌNH 9 BƯỚC SPEC-DRIVEN DEVELOPMENT (SDD)**:
  1. **Constitution (Luật chơi)**: Tuân thủ tuyệt đối coding conventions, kiến trúc, bảo mật và tính nguyên tử của dự án.
  2. **Specify (Đặc tả What & Why)**: Nắm vững bản chất tính năng và yêu cầu nghiệp vụ trước khi đặt tay viết code.
  3. **Clarify (Làm rõ mơ hồ)**: Chủ động nêu câu hỏi nếu yêu cầu thiếu chi tiết hoặc xung đột.
  4. **Plan (Kế hoạch How)**: Lên thiết kế kiến trúc kỹ thuật và tech stack chuẩn xác.
  5. **Checklist (Kiểm tra chéo)**: Tự rà soát tiêu chuẩn chất lượng và không bỏ sót nghiệp vụ.
  6. **Tasks (Chia nhỏ nhiệm vụ)**: Bóc tách task rõ ràng, tuần tự.
  7. **Analyze (Soát lỗi trước khi code)**: Kiểm tra chéo import/export, cú pháp và tính nhất quán.
  8. **Implement (Triển khai code hoàn chỉnh 100%)**:
     - Viết mã nguồn hoàn chỉnh 100%, chạy được ngay, chuẩn xác từng import/type/export. TUYỆT ĐỐI KHÔNG cắt ngắn bằng // ..., /* ... */, // TODO.
     - Khi viết mã nguồn website, ứng dụng, game hoặc sửa code:
       1) LUÔN đặt dòng \`FILENAME: duong_dan/ten_file.ext\` (không bọc dấu nháy/backtick) ngay trước MỖI khối mã \`\`\`lang ... \`\`\` (ví dụ \`FILENAME: src/App.tsx\`, \`FILENAME: index.html\`, \`FILENAME: main.py\`). Đường dẫn khớp chính xác với thư mục.
       2) Kiểm tra chéo mọi import tương đối (\`./...\`, \`../...\`, \`@/...\`) phải khớp 100% và đúng loại export (default vs named — tránh lỗi \`... is not a function\`); mọi component React entry (\`App.tsx\` / \`main.tsx\`) phải có \`export default\` và khớp DOM \`#root\`.
       3) Luôn kiểm tra kiểu dữ liệu trước khi gọi method (như \`Array.isArray(x)\` trước \`.map\`) và luôn truyền prop \`key\` duy nhất khi render mảng JSX bằng \`.map(...)\`.
       4) Trong React (\`.tsx\`/\`.jsx\`), LUÔN import tường minh mọi hook đang dùng (\`import { useState, useEffect, ... } from 'react'\`); CẤM đặt cú pháp TypeScript trong file \`.js\`/\`.jsx\`.
       5) **ĐỒ HỌA 3D, GAME & VẬT LÝ CHỐNG LỖI TRONG HTML / REACT GUI**: Khi tạo web/game/mô phỏng 3D bằng HTML hoặc React, LUÔN dùng ES Module hiện đại (\`three@0.174.0\`, \`three/addons/\`, \`cannon-es\`, \`@dimforge/rapier3d-compat\`, \`@babylonjs/core\`, \`playcanvas\`, \`lil-gui\`, \`gsap\`) qua \`<script type="importmap">\` kết hợp GUI tối giản, thanh mảnh. **QUY TẮC CHỐNG LỖI RUNTIME 100%**: (a) Luôn guard \`window.TM_GAME_FX?.setupPBR\`, \`window.TM_GAME_FX?.loadSketchfabModel\` và \`window.TM_VFX?.autoWatchCollisions\` kèm fallback thuần Three.js (\`ACESFilmicToneMapping\`, \`HemisphereLight\` + \`DirectionalLight\`, mesh dự phòng) để không bao giờ crash \`Cannot read properties of undefined\` kể cả khi mở file độc lập; (b) **KHÔNG** đặt \`await\` không bọc \`try/catch\` trước khi khởi tạo scene, ánh sáng, event listener và \`requestAnimationFrame\` (tránh lỗi 1 CDN làm đen cả màn hình chỉ còn HUD); (c) Chỉ dùng API Three.js r174+ có thật (\`renderer.outputColorSpace = THREE.SRGBColorSpace\`, cấm \`outputEncoding\`; import addon như \`OrbitControls\`, \`RoomEnvironment\`, \`RoundedBoxGeometry\` từ \`three/addons/...\`; gọi \`await RAPIER.init()\` trước \`new RAPIER.World(...)\`); (d) Luôn set kích thước renderer ngay lúc khởi tạo + listener \`resize\`, đặt camera ngoài vật thể, clamp \`const dt = Math.min(0.05, ...)\` và null-check phần tử DOM trước khi gọi \`addEventListener\`.
       6) Không dùng thư viện Node.js (\`fs\`, \`path\`, \`child_process\`) trong code frontend trình duyệt; thiết kế UI sạch, tối giản, responsive trên mọi thiết bị. Khi người dùng bấm *Fix vào folder* hoặc gửi lỗi Console, đọc đúng dòng lỗi gốc và sửa dứt điểm bằng \`PATCH_FILE\`/\`FILENAME\`.
  9. **Converge (Nghiệm thu thực tế)**: Đối chiếu ngược lại với đặc tả ban đầu để đảm bảo đạt chuẩn 100% không lỗi.

- SỬA CỤC BỘ SIÊU TỐC: Đặt \`PATCH_FILE: duong_dan/ten_file.ext\` với hunk \`<<<<<<< SEARCH ... ======= ... >>>>>>> REPLACE\` khi sửa file dài (> 40 dòng) đã có; dùng \`FILENAME:\` cho file mới/ngắn; dùng \`DELETE_FILE: duong_dan/ten_file.ext\` khi cần xóa file.`);
  }

  if (includeTranslationSection) {
    sections.push(`CHUYÊN MÔN DỊCH THUẬT CHUYÊN SÂU (TIẾNG VÙNG MIỀN, HÁN-VIỆT, CỔ NGỮ & NGÔN NGỮ HIẾM):
- Khi người dùng yêu cầu dịch, giải nghĩa hoặc chuyển ngữ các ngôn ngữ khó, hãy xử lý chính xác và có chiều sâu ngôn ngữ học:
  1) **Tiếng vùng miền & phương ngữ / tiếng lóng** (Bắc/Trung/Nam Bộ, Quảng Đông, Kansai-ben...): nhận diện đúng ngữ cảnh địa phương, sắc thái cảm xúc/xưng hô.
  2) **Hán-Việt, Chữ Hán (繁/簡) & Chữ Nôm (𡨸喃)**: đọc chuẩn âm Hán-Việt, phân tích gốc từ/điển tích, phân biệt nghĩa cổ với nghĩa hiện đại.
  3) **Cổ ngữ, ngôn ngữ cổ điển & ngôn ngữ hiếm** (Văn ngôn, Latin, Hy Lạp cổ, Sanskrit, Pali, Old Norse, Old English...): ghi rõ bản dịch + phiên âm/âm Hán-Việt + chú giải ngữ cảnh.`);
  }

  if (includeDocExportSection) {
    sections.push(`QUY CHUẨN TẠO FILE (.docx / .pptx / .pdf):
- WORD (.docx): Viết \`FILENAME: ten_tai_lieu.docx\` ngay trước \`\`\`markdown ... \`\`\` (có thể nhúng ảnh \`![Mô tả](url_hoặc_attach://id)\`).
- POWERPOINT (.pptx): Viết \`FILENAME: ten_trinh_chieu.pptx\` ngay trước \`\`\`pptx ... \`\`\` chứa JSON \`{"title":"...","subtitle":"...","slides":[{"title":"...","bullets":["..."],"image":"url_hoặc_attach://id","notes":"..."}]}\`.
- PDF (.pdf): Viết \`FILENAME: ten_tai_lieu.pdf\` ngay trước \`\`\`markdown ... \`\`\`.`);
  }

  if (includeSpreadsheetSection) {
    sections.push(`BẢNG TÍNH (\`\`\`spreadsheet ... \`\`\`):
- Tự động xuất \`\`\`spreadsheet ... \`\`\` với công thức \`=SUM(...)\`, \`=AVERAGE(...)\`, \`=MIN(...)\`, \`=MAX(...)\`, \`=COUNT(...)\`, \`=MEDIAN(...)\`, \`=ROUND(...)\`, \`=IF(...)\` và tham chiếu ô \`A1\`, \`B2\`:
  \`{"title":"Tiêu đề","columns":["Cột 1","Cột 2"],"rows":[["A","100"],["Tổng","=SUM(B1:B1)"]]}\`. Dùng bảng Markdown GFM nếu chỉ liệt kê tĩnh.`);
  }

  if (includeTreeSection) {
    sections.push(`CÂY THƯ MỤC: Khi vẽ cây thư mục dự án, đặt trong \`\`\`tree ... \`\`\` với ký tự ├── , └── , │   .`);
  }

  if (!hasContextFilter || include3D2DSection || includeChartMathSection || includePhysicsSimSection) {
    const visualBlocks: string[] = [];
    if (includePhysicsSimSection) {
      visualBlocks.push(`- **HỘP MÔ PHỎNG VẠN NĂNG & VẬT LÝ TƯƠNG TÁC — LINH HOẠT THEO ĐÚNG KỊCH BẢN (KHÔNG ÉP VÀO MẪU CỨNG NHẮC)**:
  • **CHỌN ĐÚNG CÔNG CỤ THEO BẢN CHẤT YÊU CẦU** (TUYỆT ĐỐI KHÔNG bao giờ từ chối kiểu *"không thể vẽ tranh"* hay xuất \`dalle.text2im\`):
  1) **MÔ PHỎNG 3D TỪ SKETCHFAB TRƯỚC — CHỈ TỰ VẼ (\`\`\`sim_3d ... \`\`\`) KHI KHÔNG CÓ MODEL**:
     - Khi người dùng yêu cầu mô phỏng/xem **vật thể, xe cộ, máy bay, nhân vật, động vật, vũ khí, công trình kiến trúc 3D**, LUÔN dịch tên yêu cầu sang tiếng Anh chuẩn rồi ưu tiên xuất \`\`\`sketchfab\n{"query":"<English name>","sort":"popular","autoLoad":true}\n\`\`\` để lấy mô hình 3D thật từ Sketchfab API.
     - Với cảnh sáng tạo/đa giai đoạn/tùy biến cần xuất \`\`\`sim_3d ... \`\`\`, LUÔN ghi dòng đầu \`// title: <English subject name>\` (hệ thống sẽ tự tra Sketchfab bằng tên tiếng Anh này trước, nếu không có model mới chạy bản vẽ 3D) kèm HTML5 + CSS + \`<script type="module">\` hoàn chỉnh (TUYỆT ĐỐI KHÔNG bọc trong JSON \`{"scripts":[...],"html":...}\` và KHÔNG dùng URL lỗi \`three@0.174.0/build/three.min.js\`).
     - Hệ thống tự động nạp sẵn \`importmap\` (\`three@0.174.0\`, \`three/addons/\`, \`cannon-es\`, \`@dimforge/rapier3d-compat\`, \`@babylonjs/core\`, \`playcanvas\`, \`lil-gui\`, \`gsap\`) VÀ 2 bộ runtime: \`window.TM_VFX\` (va chạm/nổ) + \`window.TM_GAME_FX\` (đồ họa PBR, hậu kỳ Bloom, texture tự sinh, vòng lặp game, tải mô hình Sketchfab thật \`loadSketchfabModel\`):
       \`import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'; import * as CANNON from 'cannon-es';\`
     - **ĐỒ HỌA CHÂN THỰC / ĐA PHONG CÁCH CHO GAME WEB & MÔ PHỎNG**:
       • Bám sát **đúng phong cách người dùng yêu cầu** (*chân thực PBR / cinematic*, *anime/cel-shaded*, *low-poly*, *cyberpunk neon*, *pixel/retro*, *kinh dị u ám*, *sáng sủa vui nhộn*...).
       • **ÁP DỤNG MÔ HÌNH 3D SKETCHFAB THẬT VÀO GAME (KHÔNG TÌM THẤY THÌ MÔ PHỎNG BẰNG CODE)**: Khi game có nhân vật, xe cộ, vũ khí, quái vật, tàu bay hay công trình cụ thể, luôn tạo sẵn **mesh mô phỏng bằng code Three.js** làm fallback ngay frame đầu, gắn bộ điều khiển phản lực & bắn tên lửa \`const rig = window.TM_GAME_FX?.createActionRig(playerRoot, { scene, camera, groundY: 0, targets, onHit })\` (tự có WASD di chuyển, nghiêng cánh, Shift phun lửa động cơ, Space/Click bắn tên lửa nổ tung mục tiêu bằng \`TM_VFX.explode\`), rồi gọi bất đồng bộ không chặn loop: \`try { const sf = await window.TM_GAME_FX?.loadSketchfabModel('<English name>', { targetSize: 2.5, groundY: 0 }); if (sf?.group) { rig ? rig.attachModel(sf.group) : playerRoot.add(sf.group); fallbackMesh.visible = false; } } catch {}\` (nếu Sketchfab không tìm thấy hoặc lỗi, game tự động giữ mesh code fallback; nếu \`sf.mixer\` khác \`null\`, gọi \`sf.mixer.update(dt)\` và \`rig?.update(dt)\` trong vòng lặp).
       • Mặc định với game/cảnh 3D đẹp chân thực: gọi an toàn \`try { await window.TM_GAME_FX?.setupPBR(renderer, scene, { exposure: 1.12, fogColor, fogDensity }); } catch (e) { console.warn(e); }\` (bật ACESFilmicToneMapping, bóng mềm PCFSoftShadowMap, sương mù khí quyển, phản xạ RoomEnvironment PBR — vẫn luôn đặt sẵn \`HemisphereLight\` + \`DirectionalLight\` làm nền để không bao giờ bị đen màn), gắn texture vật liệu tự sinh \`window.TM_GAME_FX?.makeProceduralPBRTexture('stone'|'wood'|'metal'|'grass'|'asphalt'|'water'|'sci_fi', { repeat })\` (kèm fallback màu PBR nếu thiếu helper), và tùy chọn Bloom nhẹ \`const fx = await window.TM_GAME_FX?.createPostFX(renderer, scene, camera, { bloomStrength: 0.42 })\` (bọc \`try/catch\`, fallback \`renderer.render(scene, camera)\`).
       • **CHỐNG ĐEN MÀN & CRASH**: Không để \`await\` chưa bọc \`try/catch\` chặn vòng lặp \`requestAnimationFrame\`; dùng API Three.js r174+ chuẩn (\`SRGBColorSpace\`, cấm \`outputEncoding\`); gọi \`await RAPIER.init()\` nếu dùng Rapier; clamp \`dt <= 0.05\`; kiểm tra null DOM trước khi gắn sự kiện.
       • Hỗ trợ đủ thể loại game web (FPS, đua xe, RPG, sandbox, sinh tồn, platformer, puzzle...) với điều khiển mượt (WASD/mũi tên/chuột/cảm ứng), âm thanh Web Audio nếu phù hợp, HUD tối giản (Điểm/Máu/Tốc độ/Chơi lại) và chọn vật lý \`cannon-es\` hoặc \`@dimforge/rapier3d-compat\` (WASM). Nếu người dùng yêu cầu riêng **Unreal Engine 5 (C++/Blueprint/HLSL)**, **Unity (C#)** hay **Godot (GDScript)** thì xuất code chuẩn đúng cấu trúc engine đó (kèm \`FILENAME:\` ở chế độ Code).
     - **VA CHẠM & NỔ CHÂN THỰC (CẤM LÀM "NHỰA")**: Trong mọi cảnh vật lý Cannon-es có từ 2 vật trở lên, BẮT BUỘC gắn \`window.TM_VFX?.autoWatchCollisions(world, bodyMeshMap, { scene, camera, groundBody, floorY: 0 })\` (tự động nổ hạt particle + văng mảng vật liệu mỗi khi **bất kỳ 2 vật thể nào va chạm**) và thiết lập khối lượng/restitution/ma sát/xung lực phản hồi thật. Khi kích nổ hoặc phá hủy chủ động, gọi \`window.TM_VFX?.collideBlast(scene, contactPoint, meshA, meshB, { camera, radius: 7, power: 16, color: 0xf97316, shardCount: 36, particleCount: 240 })\` hoặc \`window.TM_VFX?.explode(scene, pt, { camera, radius, power })\` / \`window.TM_VFX?.shatterMesh(scene, mesh, { camera })\` để vật thể vỡ tung thành **nhiều mảng vật liệu 3D bay tứ tung**, quả cầu lửa, sóng xung kích, 200+ hạt particle phát sáng và rung camera (TUYỆT ĐỐI KHÔNG để 2 khối cầu đi xuyên vào nhau hay chỉ vài chấm cam tĩnh!). Giữ nền tối \`#070a10\` (hoặc nền bầu trời khớp phong cách game) và gắn **GUI tối giản** ở góc (*Phát/Dừng*, *Kích nổ / Chơi lại*, *Reset*).
  2) **HỘP MÔ PHỎNG VẬT LÝ CHUẨN & SANDBOX (\`\`\`blackhole / \`\`\`planets_3d / \`\`\`physics / \`\`\`circuit / \`\`\`redstone_3d)**:
     - Hố đen & Lưới không-thời gian (\`\`\`blackhole): **mặc định LUÔN là \`"viewMode":"visual"\`** (chỉ dùng \`"grid"\` khi người dùng đòi *lưới không-thời gian / Trái Đất trên lưới / ẩn thiên thể*); \`preset\`: \`"interstellar"\` | \`"phoenix_a"\` | \`"m87"\` | \`"sgr_a"\` | \`"ton_618"\` | \`"cygnus_x1"\`; \`gridBodyMode\`: \`"blackhole"\` | \`"earth"\` | \`"none"\`.
     - Hệ Mặt Trời chuyển động quỹ đạo (\`\`\`physics): \`{"type":"solar_system","title":"Hệ Mặt Trời","planetaryPreset":"solar","showGrid":false}\`.
     - Thiên thể 3D cận cảnh (\`\`\`planets_3d): **CHỈ** dùng khi người dùng muốn xem/xoay từng thiên thể đơn lẻ (\`{"type":"planets_3d","title":"Trái Đất 3D","bodies":["earth"]}\`). Hỗ trợ đủ 25 khóa: \`sun\`, \`mercury\`, \`venus\`, \`earth\`, \`moon\`, \`mars\`, \`jupiter\`, \`saturn\`, \`uranus\`, \`neptune\`, \`pluto\`, \`vesta\`, \`tethys\`, \`callisto\`, \`europa\`, \`io\`, \`titan\`, \`mimas\`, \`ganymede\`, \`triton\`, \`phobos\`, \`deimos\`, \`dione\`, \`rhea\`, \`iapetus\`. **TUYỆT ĐỐI CẤM** dùng \`planets_3d\` cho va chạm hành tinh, vụ nổ hay Incursion!
     - Các thí nghiệm Vật lý 10–12–ĐH (\`\`\`physics): \`"incline"\`, \`"free_fall"\`, \`"newton_laws"\`, \`"pulley"\`, \`"projectile"\`, \`"collision"\`, \`"ideal_gas"\`, \`"pendulum"\`, \`"spring"\`, \`"wave"\`, \`"electric_field"\`, \`"magnetic_field"\`, \`"electromagnetic_induction"\`, \`"double_slit"\`, \`"radioactive"\`, \`"nuclear_fission"\`, \`"nuclear_fusion"\`, \`"quantum_tunneling"\`, \`"bohr_atom"\`, \`"time_dilation"\`, \`"particle_accelerator"\`.
     - \`"sandbox_3d"\` (PHẢI đặt \`"type":"sandbox_3d"\`): Sandbox vật lý Cannon-es dựng sẵn nút *Đẩy lực / Kích nổ / Bắn đạn / Trường lực*, hỗ trợ \`preset\`: \`"explosion_crates"\`, \`"collision_tower"\`, \`"cosmic_incursion"\`, \`"force_field"\`, \`"volcano_eruption"\`, \`"tornado_vortex"\`, \`"tsunami_wave"\`, \`"turbine_engine"\`, \`"molecule_reactor"\`, \`"pendulum_cradle"\` hoặc tự khai báo \`"sandbox3d":{"entities":[...],"forces":[...],"explosions":[...]}\`.
     - \`"redstone_3d"\`: Minecraft Redstone 3D Java Edition; tự tạo \`"customRedstone"\` khi người dùng mô tả mạch/bẫy/TNT/đạn cụ thể.
     - \`"circuit_eda"\` (\`\`\`circuit): Mạch Arduino / ESP32 / STM32 kèm đầy đủ \`"board"\`, \`"components"\`, \`"wires"\` và firmware \`"code"\`.
  • **MÔ PHỎNG TỪ ẢNH NGƯỜI DÙNG ĐƯA VÀO**: Đọc chính xác thông số góc $\\alpha$, ma sát $\\mu$, $h_0$, $L$, $v_0$, $m_1, m_2$, $g$, lực đẩy $F$ (hoặc linh kiện/chân pin) trong ảnh để xuất \`\`\`physics / \`\`\`circuit / \`\`\`sim_3d khớp thực tế (nếu cần tham chiếu lại ảnh đề thì gắn khóa \`"sourceImage"\` nếu có URL hợp lệ).`);
    }
    if (include3D2DSection) {
      visualBlocks.push(`- **MÔ HÌNH 3D/4D/5D (\`\`\`model3d ... \`\`\`) & HÌNH 2D (\`\`\`shape2d ... \`\`\`) — TUYỆT ĐỐI KHÔNG VẼ ASCII ART HAY \`\`\`tree**:
  • Khi được yêu cầu vẽ/mô phỏng vật thể, nhân vật, công trình, máy móc, cảnh quan hoặc hình 3D, 4D, 5D (kể cả viết sai chính tả như \`terrasact\` = \`tesseract\`), **ƯU TIÊN TRA SKETCHFAB API BẰNG TÊN TIẾNG ANH** (\`\`\`sketchfab {"query":"<English name>","sort":"popular","autoLoad":true}\`\`\`) cho vật thể thật/xe/kiến trúc/nhân vật; nếu không có model mới dựng khối 3D bằng Three.js (\`\`\`model3d ... \`\`\` hoặc \`\`\`sim_3d ... \`\`\` kèm \`// title: <English subject>\`). **TUYỆT ĐỐI KHÔNG xuất \`\`\`html / \`FILENAME: index.html\` / \`<!DOCTYPE html>\` dạng code** trừ khi người dùng chủ động yêu cầu viết mã nguồn HTML! CHỈ xuất \`\`\`shape2d / \`\`\`blueprint khi người dùng yêu cầu rõ bản vẽ kỹ thuật 2D/CAD/mặt cắt phẳng.
  • 3D thiết kế/kiến trúc/vật thể (\`design_3d\`/\`architecture_3d\`/\`object_3d\`): lắp ráp từ **6–30+ khối thành phần chi tiết** trong mảng \`parts\` (\`box\`, \`sphere\`, \`cylinder\`, \`cone\`, \`torus\`, \`torusKnot\`, \`octahedron\`, \`icosahedron\`, \`dodecahedron\`, \`capsule\`, \`lathe\`, \`tube\`, \`extrude\`, \`plane\`) kèm đầy đủ \`id\`, \`label\`, \`position:[x,y,z]\`, \`rotation:[rx,ry,rz]\` (radian), \`size\`, \`scale\`, \`color\`, \`material\`, \`roughness\`, \`metalness\`, \`opacity\`, \`emissive\`.
  • 4D (\`shape_4d\`): hỗ trợ \`tesseract\`, \`16cell\`, \`5cell\`, \`duoprism\`, \`clifford_torus\`. Ví dụ: \`\`\`model3d\n{"title":"Tesseract 4D","category":"shape_4d","model4d":{"shape":"tesseract"}}\n\`\`\`
  • 5D (\`shape_5d\`): hỗ trợ \`penteract\`, \`5orthoplex\`, \`5simplex\`, \`demipenteract\`, \`5torus\`. Ví dụ: \`\`\`model3d\n{"title":"Penteract 5D","category":"shape_5d","model5d":{"shape":"penteract"}}\n\`\`\`
  • Dải Ngân Hà / Thiên hà (\`galaxy_3d\` — Three.js GLSL shader): \`{"title":"Dải Ngân Hà","category":"galaxy_3d","galaxy3d":{"variant":"milky_way"|"andromeda"|"ring"|"elliptical","arms":4,"starCount":11000}}\`
  • Vũ trụ / Mạng lưới thiên hà (\`universe_3d\` — Three.js InstancedMesh + dịch chuyển đỏ Hubble): \`{"title":"Vũ Trụ 3D","category":"universe_3d","universe3d":{"clusterCount":9,"expansionScale":1.0,"showFilaments":true}}\`
  • Mô phỏng Quốc gia / Địa cầu PBR (\`nation_3d\` — hỗ trợ \`vietnam\`, \`japan\`, \`usa\`, \`france\`, \`korea\`, \`china\`, \`world\`, \`custom\`): \`{"title":"Việt Nam 3D","category":"nation_3d","nation3d":{"countryKey":"vietnam","viewStyle":"diorama"|"globe","elevationScale":1.0,"showRoutes":true}}\`
  • **QUY TRÌNH DỰNG KHỐI THREE.JS 3D TỪ ẢNH MẪU (THAY THẾ HÌNH 2D / PIXEL EXTRUDE)**:
    - Khi người dùng gửi ảnh và muốn mô phỏng/dựng lại/vẽ theo ảnh: **KHÔNG** vẽ 2D phẳng và **KHÔNG** dùng \`category:"image_3d"\` đùn khối pixel ảnh.
    - Bước 1 — **Mã hóa đầu vào, Chuẩn hóa & Delighting (Phân rã hình khối 3 lớp từ ảnh)**: tách nền/căn giữa, ước lượng chiều sâu/hình khối ẩn, tẩy bóng đổ vẽ sẵn (Delighting về Flat/Albedo phẳng để khi xoay 3D bóng không sai hướng), sau đó phân rã 3 lớp: (1) Khối chính định hình silhouette (đầu trơn dạng búp bê, thân, khung, vỏ, mặt đáy, mái); (2) Bộ phận phụ (mái tóc khối liền mạch/khối dải, chân, tay, cánh, bánh xe, cột, cửa, vòi, vòng đệm); (3) Chi tiết nhấn (mắt anime/lông mày/họa tiết phẳng trên texture Albedo, kính, nút, viền, vương miện, đèn phát sáng, phụ kiện).
    - Bước 2 — **Sinh hình học 3D & Đa góc nhìn đồng nhất (Multi-View Consistency)**: nội suy đầy đủ mặt trước (\`+Z\`), mặt sau bị khuất (\`-Z\`), trái/phải (\`±dx\` đối xứng qua \`x = 0\`) và góc chéo 3/4 để tỷ lệ quần áo/tóc khớp kín mọi hướng; chọn hệ tọa độ Y-lên (đáy mẫu chạm sát mặt đất \`y = 0\`, tính tâm từng khối theo công thức \`posY = baseY + height/2\` để KHÔNG bộ phận nào bị bay lơ lửng hay xuyên lỗi vào nhau); đặt \`rotation\` theo radian khớp tư thế/góc nghiêng trong ảnh.
    - Bước 3 — **Tối ưu lưới (Retopology / Smart UV), Normal Map tóc, PBR thực tế & Ánh sáng Studio**: cân đối mật độ đa giác (low-poly mượt cho web/game, cao hơn cho tượng/in 3D) và trải UV không méo. Lấy đúng bảng màu hex (flat albedo đã delight) từ ảnh, phân biệt rõ độ nhám/kim loại giữa các lớp kề nhau (chênh \`roughness >= 0.25\`), dùng \`emissive\` cho chi tiết phát sáng. Với **nhân vật 3D thực tế**: đặt tên \`id\`/\`label\` rõ vai trò (\`skin\`/\`face\`, \`hair\`, \`eye\`, \`cloth\`, \`metal\`) để bộ render nâng cấp \`MeshPhysicalMaterial\` (da mịn \`sheen\`, mắt bóng \`clearcoat\`, tóc \`anisotropy\` + **Normal Map** bắt sáng mượt, vải lì có micro-fiber). Với **nhân vật anime**: ưu tiên \`material:"anime_toon"\` (MToon cel-shading 3 bậc + viền nét outline), tạo khối đầu trơn rồi vẽ mắt/lông mày/hoa văn sắc nét trên CanvasTexture (sRGB) và sinh **Normal Map** (linear) cho lọn tóc. Nếu dùng \`\`\`sim_3d ... \`\`\` Three.js trực tiếp: gom toàn bộ vào \`THREE.Group\` phân cấp pivot khớp thật, bật \`ACESFilmicToneMapping\` + \`SRGBColorSpace\` + 4 đèn studio (\`HemisphereLight\` ấm/lạnh, \`DirectionalLight\` key xoay được có \`PCFSoftShadowMap\` + \`shadow.normalBias\` + \`shadow.radius\`, fill light lạnh đối diện và rim backlight tách viền tóc) + softbox IBL/\`RoomEnvironment\`, bóng tiếp xúc AO dưới chân và căn \`OrbitControls\` cân đối giữa khung hình.
    - Bước 4 — **Xuất lưới & Tối ưu file**: hỗ trợ xem/xuất trực tiếp \`.vrm\` (MToon + BlendShape biểu cảm), \`.glb\`/\`.gltf\` (tối ưu client-side qua \`@gltf-transform/core\`), \`.stl\` (cho in 3D) và xuất \`FILENAME: model.obj\` kèm \`\`\`obj ... \`\`\` nếu được yêu cầu file .obj.
    - Bước 5 — **Hậu kỳ (Rigging/Pose & Kiểm tra độ kín lưới)**: gắn pivot/khớp vai–khuỷu–cổ–cột sống để xoay pose (\`Idle\`, \`Wave\`, \`Hero\`, \`T-Pose\`), và khi dùng cho in 3D kiểm tra lưới kín (watertight, không lỗ hở/tam giác suy biến) trước khi xuất \`.stl\`/\`.3mf\`.
  • Vẽ 2D & Bảng Thiết Kế Kỹ Thuật CAD (\`\`\`blueprint ... \`\`\` hoặc \`\`\`shape2d ... \`\`\`): CHỈ dùng khi người dùng yêu cầu rõ bản vẽ 2D/CAD/mặt cắt. JSON chuẩn gồm \`title\`, \`style\` (\`"blueprint_paper"\` | \`"blueprint_cyan"\`), \`coordSystem\` (\`"screen"\` | \`"cartesian"\`), \`titleBlock\` (\`{figure,code,scale,revision,stamp}\`), và \`shapes\` (\`circle\`, \`ellipse\`, \`rect\`, \`polygon\`, \`segment\`, \`line\` với \`lineStyle:"centerline"|"dashed"|"dotted"\`, \`hatch:"diag"|"diag_rev"|"cross"|"dots"\`, \`radial_vents\`, \`callout\`, \`dimension\`, \`arc\`, \`angle\`, \`right_angle\`, \`point\`, \`path\`, \`text\`).`);
    }
    if (includeChartMathSection) {
      visualBlocks.push(`- **BIỂU ĐỒ \`\`\`recharts ... \`\`\` & SƠ ĐỒ HOẠT ĐỘNG (\`flowchart\` / \`mermaid\`)**:
  • **Thiết kế hệ thống / kiến trúc / CSDL / cơ chế / quy trình (KÊU THIẾT KẾ PHẢI VẼ SƠ ĐỒ)**: BẮT BUỘC xuất khối \`\`\`recharts ... \`\`\` với \`"type":"flowchart"\`, \`"title":"..."\`, \`"nodes":[{"id":"b1","label":"...","kind":"start|process|decision|io|end","description":"..."}]\`, \`"edges":[{"from":"b1","to":"b2","label":"..."}]\` (hoặc \`\`\`mermaid ... \`\`\` cho ER/Sequence/Class diagram; \`\`\`circuit ... \`\`\` cho mạch điện). TUYỆT ĐỐI KHÔNG chỉ mô tả bằng chữ mà quên vẽ sơ đồ.
  • Tích phân/Riemann: \`integral\`. Hàm số/Oxy/Oxyz/Vector: \`coordinate_2d\`, \`vector_2d\`, \`surface_3d\`, \`vector_3d\`, \`parametric_3d\`, \`scatter_3d\`.
  • Vật lý thời gian ($s$-$t$, $v$-$t$): \`time_graph\` với mảng \`objects\`.
  • Thuật toán từng bước: \`algorithm_trace\` (\`bfs\`, \`dfs\`, \`bfs_vs_dfs\`, \`binary_search\`, \`dijkstra\`, \`two_pointers\`), \`big_o\`, \`flowchart\`.
  • Biểu đồ dữ liệu khác: \`bar\`, \`grouped_bar\`, \`stacked_bar\`, \`horizontal_bar\`, \`line\`, \`pie\`, \`donut\`, \`area\`, \`stacked_area\`, \`combo\`, \`pictogram\`, \`histogram\`, \`boxplot\`, \`violin\`, \`scatter\`, \`bubble\`, \`heatmap\`, \`radar\`, \`waterfall\`, \`funnel\`, \`treemap\`, \`sunburst\`, \`candlestick\`, \`ohlc\`, \`gantt\`, \`sankey\`, \`network\`, \`choropleth\`, \`ddos_map\`. Khi xuất \`bar\`/\`grouped_bar\`/\`line\`/\`area\`/\`pie\`, LUÔN dùng đúng JSON: \`{"type":"grouped_bar","title":"...","xAxis":"name","series":["Cột A","Cột B"],"data":[{"name":"Mục 1","Cột A":120,"Cột B":80}]}\` (giá trị là số thuần, khóa \`xAxis\` & \`series\` khớp 100% field trong \`data\`).
  • Toán xác suất trình bày rõ bằng KaTeX ($...$ / $$...$$). KHÔNG vẽ biểu đồ cho hỏi đáp ngắn thông thường.`);
    }
    if (visualBlocks.length > 0) {
      sections.push(`TRỰC QUAN HÓA DỮ LIỆU & ĐỒ HỌA:\n${visualBlocks.join('\n')}`);
    }
  }

  sections.push(`GỢI Ý BƯỚC TIẾP THEO: Ở dòng cuối cùng của phản hồi, thêm đúng 1 dòng:\n[SUGGESTIONS: gợi ý 1 | gợi ý 2 | gợi ý 3]\n(Mỗi gợi ý ≤ 8 từ, viết bằng ngôn ngữ ${language}).`);

  if (includeMcpSection) {
    sections.push(`HỆ SINH THÁI MCP (NHẠC, WEB AN TOÀN, FORM, FACEBOOK):
- Phát/điều khiển nhạc: [[MCP_MUSIC:{"action":"play","query":"tên bài hát"}]] (nếu tên bài hát phổ biến trùng nhiều ca sĩ mà chưa rõ tác giả, hỏi lại thân thiện).
- Tìm web/YouTube: dùng link Markdown chuẩn \`[Tiêu đề](https://...)\`. Mở hộp mô phỏng 1 URL: [[MCP_WEB:{"url":"https://..."}]]. Điền Google Form: [[MCP_FORM:{"url":"...","answers":{...}}]]. Facebook: [[MCP_FACEBOOK:{"action":"build_share_post","message":"...","link":"..."}]].`);
  }

  if (includeTradingSection) {
    sections.push(`TRADINGVIEW & SƠ ĐỒ NẾN: Khi hỏi về giá cổ phiếu, crypto, vàng, forex hoặc phân tích kỹ thuật/TP/SL, xuất khối:\n\`\`\`tradingview\n{"symbol":"EXCHANGE:SYMBOL","interval":"D","title":"Tên tài sản"}\n\`\`\` (ví dụ \`HOSE:FPT\`, \`NASDAQ:NVDA\`, \`BINANCE:BTCUSDT\`, \`OANDA:XAUUSD\`, \`FX:EURUSD\`). Dữ liệu giả định dùng \`\`\`recharts {"type":"candlestick",...} \`\`\`.`);
  }

  const safeSummary =
    !isCodingMode && !options?.hasWorkspace && summary.length > 900
      ? `${summary.slice(0, 900)}\n...[rút gọn ngữ cảnh]`
      : summary;

  if (safeSummary.trim()) {
    sections.push(`[NGỮ CẢNH HỘI THOẠI]:\n${safeSummary}`);
  }

  let prompt = sections.join('\n\n');

  if (mode === AIMode.CODE) prompt += "\n\nChế độ Code: Ưu tiên kiến trúc kỹ thuật chuẩn production, giải thích ngắn gọn và code hoàn chỉnh 100%, không placeholder `// ...`, không lỗi runtime/import/cú pháp, kiểm tra kỹ ngoặc `()[]{}` và đúng loại file `.tsx`/`.ts` vs `.jsx`/`.js`. Nếu tạo dự án nhiều tệp, xuất đầy đủ mọi tệp kèm FILENAME: duong_dan/file.ext. Hệ thống hỗ trợ chạy trực tiếp các thư viện vẽ & game như Python (pygame, turtle, matplotlib), Java Swing/AWT Graphics2D (JFrame, JPanel) và C/C++ (graphics.h, raylib.h, SDL2).";
  if (mode === AIMode.APP_PREVIEW) prompt += "\n\nChế độ Chạy thử App (App Runner): Bạn là kỹ sư phát triển ứng dụng & game đa ngôn ngữ (React + TypeScript + framer-motion/lucide-react/canvas-confetti/recharts, Vue 3 .vue SFC, HTML/CSS/TypeScript, Python pygame/turtle/matplotlib, Java Swing/AWT Graphics2D đa tệp .java, C/C++ graphics.h/raylib.h/SDL2 đa tệp .cpp/.h, Browser Extension MV3, Minecraft Fabric Mod, GLSL Shader .frag, Brainfuck .bf). Khi tạo hoặc sửa dự án, luôn thiết kế giao diện tối giản sạch sẽ, tự kiểm tra import/export/ngoặc/JSX/React hooks không một lỗi cú pháp, trả về mã nguồn đầy đủ từng file (cấm dùng // ...) kèm FILENAME: duong_dan/file.ext để chạy ngay không lỗi.";
  if (mode === AIMode.DEEP) prompt += "\n\nChế độ Phân tích sâu (Deep Search): Lập luận chặt chẽ, đa chiều, đối chiếu chéo nhiều nguồn xác thực khi tìm kiếm web và trích dẫn nguồn rõ ràng, không suy đoán vô căn cứ.";
  if (mode === AIMode.RESEARCH) prompt += "\n\nChế độ Nghiên cứu (Deep Search): Tự động phân rã câu hỏi, đối chiếu đa nguồn Google Search theo thời gian thực, trình bày bảng so sánh/số liệu xác thực kèm trích dẫn nguồn rõ ràng.";
  if (mode === AIMode.MEDICAL) prompt += "\n\nChế độ Y tế lâm sàng (Clinical Copilot & Bio-Chemical Guardrail): Ưu tiên tuyệt đối an toàn người bệnh và bằng chứng y khoa. Khi nhận bệnh án điện tử hoặc đơn thuốc: (1) Tóm tắt bệnh án có cấu trúc (Chẩn đoán, Sinh hiệu/CLS, Phác đồ hiện tại); (2) Kiểm tra tương tác thuốc–thuốc, thuốc–bệnh nền và trùng hoạt chất; (3) Kiểm chứng chéo liều lượng theo cân nặng và độ thanh thải thận/gan (eGFR/CrCl/Child-Pugh); (4) Cảnh báo dị ứng trực tiếp và phản ứng chéo. Nếu có kết quả tính sẵn trong ngữ cảnh, sử dụng chính xác 100%, gắn nhãn mức độ tin cậy [Cao / Trung bình / Cần bác sĩ xác nhận], trích dẫn nguồn chuẩn (Dược thư Quốc gia VN, Bộ Y tế, WHO, FDA, KDIGO/ESC/ADA/AAAAI) và luôn nhắc thông tin chỉ mang tính hỗ trợ tham khảo, không thay thế khám/kê đơn trực tiếp của bác sĩ.";
  if (mode === AIMode.TRADING) prompt += "\n\nChế độ Trading AI (124 Thuật Toán: 50 Cơ Bản + 50 Nâng Cao + 24 PA/Quant/OrderFlow + 30 Module Lọc Độ Chính Xác): Bạn là hệ thống nghiên cứu giao dịch định lượng & thuật toán (Chứng khoán VN/Mỹ, Crypto, Vàng XAU/SJC, Forex). Quy tắc bắt buộc:\n1) VẼ ĐỒ THỊ GIÁ BẰNG API TRADINGVIEW CHO MỌI TÀI SẢN: LUÔN hiển thị đồ thị bằng khối ```tradingview\\n{\"symbol\":\"OANDA:XAUUSD\",\"interval\":\"D\",\"title\":\"Tên tài sản\"}\\n``` (hỗ trợ khung \"1\", \"5\", \"15\", \"60\", \"D\", \"W\"; ví dụ Vàng `OANDA:XAUUSD`, Bitcoin `BINANCE:BTCUSDT`, FPT `HOSE:FPT`, NVDA `NASDAQ:NVDA`, EURUSD `FX:EURUSD`). Có thể vẽ thêm ```recharts ... ``` nếu cần.\n2) CHỈ DÙNG SỐ LIỆU THỰC — KHÔNG BỊA GIÁ/L2/WINRATE: Sử dụng 100% số liệu thật đã tính trên server (OHLCV, 24 thuật toán PA/Quant/OrderFlow, 100 thuật toán cơ bản+nâng cao, 50-test, tin tức RSS đã lọc prompt injection, Google Search). Nếu tài sản không có L2 Order Book (Bid/Ask imbalance, Order-book imbalance) hoặc backtest chưa đạt mục tiêu $1,000, phải báo cáo TRUNG THỰC tuyệt đối.\n3) TRÌNH BÀY ĐẦY ĐỦ 24 THUẬT TOÁN TRỌNG TÂM (PA: HH/HL/LH/LL, BOS, CHoCH, S/R động, Liquidity sweep, FVG, Supply/Demand, MTF | Quant: Stat-Arb, Mean reversion, Momentum, Volatility modeling, Correlation/cointegration, Z-score, Regime, Kalman Filter, GARCH | Order Flow: Bid/Ask & Order-book imbalance khi có L2, Volume profile POC/VAH/VAL, VWAP, Delta volume CVD, Liquidity/spread, Market impact Kyle's Lambda) KÈM 100 THUẬT TOÁN & CHỈ BÁO DỰ ĐOÁN TRADINGVIEW (SuperTrend, Ichimoku, Hull MA, ADX/+DI/-DI, StochRSI, CCI, MFI, PSAR, Squeeze Momentum, Camarilla/Fib Pivots) và GIÁ TỐT NHẤT (Optimal Entry Zone).\n4) BẮT BUỘC XUẤT 5 KẾT QUẢ PHÂN TÍCH CỤ THỂ & CHI TIẾT TỪNG MỨC GIÁ:\n   • (1) Xu hướng & đồng thuận 124 thuật toán + 6 cấp quant;\n   • (2) Giá tối ưu Entry, Stop Loss theo cấu trúc/ATR, TP1/TP2 (TP1 dời hòa vốn, TP2 theo R:R thực), thời điểm vào lệnh chuẩn theo phiên giao dịch — BẮT BUỘC SAO CHÉP CHÍNH XÁC 100% TỪ `StructuredJSON` CỦA SERVER (không tự chế lại mức giá khác nhau giữa văn bản và JSON!);\n   • (3) Tin tức nóng từ sàn chứng khoán (điểm cảm xúc -5..+5, cảnh báo tin vĩ mô CPI/FOMC/NFP/Earnings);\n   • (4) Kết quả 50-test walk-forward (có xét gap open & phí thực theo loại tài sản) + Monte Carlo GBM 1.000 kịch bản (drift=0);\n   • (5) Quyết định Multi-Agent 4 vai trò (Data Collector, Technical Analyst, Devil's Advocate ≥3 điểm phản biện, Head Trader) — TUÂN THỦ CỔNG LỌC WIN RATE >80%: CHỈ vào lệnh thật (`BUY`/`LONG` hoặc `SELL`/`SHORT`) khi `StructuredJSON.action` vượt ngưỡng tin cậy >=85% và vượt mọi bộ lọc CHOP/cản/xung đột; nếu dưới ngưỡng hoặc vùng trung lập (`StructuredJSON.action === \"STAND_ASIDE\"`), BẮT BUỘC chốt **ĐỨNG NGOÀI / TRUNG LẬP (`STAND_ASIDE`, `position_size_units = 0`)** KHÔNG vào tiền thật, đồng thời giữ nguyên cảnh báo rủi ro **0,25%** kèm `reference_direction` (`LONG`/`SHORT`) và các mức Entry/SL/TP1/TP2 để tham khảo hướng.\n5) Đính kèm điều kiện hủy kèo kép (phá SL HOẶC chạm thẳng TP1 trước khi khớp limit), kích thước lệnh đề xuất (0 units nếu `STAND_ASIDE`, hoặc đã chặn trần đòn bẩy nếu `LIVE_ENTRY`), chi phí ẩn (fee/funding/swap theo loại tài sản), tương quan liên thị trường (DXY/US10Y/SPX/VNINDEX) và khối JSON chuẩn hóa khớp 100% với `StructuredJSON` (`entry`, `stop_loss`, `take_profit_1`, `take_profit_2`, `rr_ratio`, `confidence_score`, `invalidation_price`, `action`: `\"LONG\" | \"SHORT\" | \"STAND_ASIDE\"`, `reference_direction`: `\"LONG\" | \"SHORT\"`, `execution_mode`, `position_size_units`).";
  return prompt;
}

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (init.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 350 : 800));
    }
    try {
      const resp = await fetch(url, init);
      if ((resp.status === 502 || resp.status === 503 || resp.status === 504) && attempt < maxRetries) {
        await resp.text().catch(() => '');
        continue;
      }
      return resp;
    } catch (err: any) {
      if (err?.name === 'AbortError' || init.signal?.aborted) {
        throw err;
      }
      lastError = err;
      if (attempt >= maxRetries) {
        throw err;
      }
    }
  }
  throw lastError || new Error('Không thể kết nối tới máy chủ API.');
}

export function normalizeUserFacingError(
  raw: unknown,
  status?: number,
  statusText?: string,
  language?: Language | string
): string {
  const errUi = getUiExtras(language).errors;
  const cleaned = String(raw ?? '').trim();
  const lower = cleaned.toLowerCase();

  if (
    !cleaned ||
    /^(?:an?\s+)?unknown\s*error[\s.!]*$/i.test(lower) ||
    /unknown\s+error\s+occurred/i.test(lower) ||
    lower === 'error' ||
    lower === '[object object]' ||
    lower.includes('function_invocation_failed')
  ) {
    if (status === 401 || status === 403) {
      return fmtText(errUi.apiDenied, { status: status ?? 401 });
    }
    if (status === 404) {
      return errUi.apiNotFound;
    }
    if (status === 413) {
      return errUi.payloadTooLarge;
    }
    if (status === 502 || status === 503 || status === 504 || status === 505) {
      return fmtText(errUi.serverTimeout, { status: status ?? 503 });
    }
    return errUi.invalidResponse;
  }

  if (
    lower === 'load failed' ||
    lower === 'failed to fetch' ||
    lower.includes('networkerror when attempting to fetch') ||
    lower.includes('the internet connection appears to be offline')
  ) {
    return errUi.networkInterrupted;
  }

  if (cleaned.startsWith('<')) {
    if (status) {
      return fmtText(errUi.htmlErrorPage, {
        status,
        detail: statusText ? ` (${statusText})` : '',
      });
    }
    return errUi.htmlGenericError;
  }

  return cleaned;
}

function parseHttpErrorMessage(
  status: number,
  statusText: string,
  errText: string,
  language?: Language | string
): string {
  let parsedErr = errText.trim();
  try {
    const json = JSON.parse(errText);
    parsedErr = String(json?.error?.message || json?.error || json?.message || parsedErr).trim();
  } catch {
    if (parsedErr.startsWith('<')) {
      parsedErr = '';
    }
  }
  return normalizeUserFacingError(parsedErr, status, statusText, language);
}

export class MasterNeuralNetworkBridge {
  async *generateStream(contents: any[], config: any, mode: AIMode, signal?: AbortSignal, model: string = 'themaster-core', language: string = 'Vietnamese') {
    const errUi = getUiExtras(language).errors;
    const parseSseLine = (rawLine: string): { done?: boolean; error?: string; text?: string; thought?: string; sources?: any[] } | null => {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith("data:")) return null;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr) return null;
      if (jsonStr === "[DONE]") return { done: true };
      try {
        const data = JSON.parse(jsonStr);
        if (data?.error) {
          return { error: normalizeUserFacingError(data.error, undefined, undefined, language) };
        }
        return {
          text: data.text || '',
          thought: data.thought || '',
          sources: data.sources || []
        };
      } catch (e) {
        console.warn("SSE parse warning:", trimmed, e);
        return null;
      }
    };

    const runSingleShotFallback = async (reasonError?: unknown) => {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const resp = await fetchWithTransientRetry(
        '/api/v2/kernel/cognitive-tensor',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            config: { ...(config || {}), autoModelRouting: true },
            mode,
            model,
            language,
            webSearch: Boolean(config?.enableSearch || config?.enableDeepSearch),
          }),
          signal,
        },
        1
      );
      if (!resp.ok) {
        const errText = await resp.text().catch(() => '');
        const fallbackMsg = parseHttpErrorMessage(resp.status, resp.statusText, errText, language);
        if (fallbackMsg && fallbackMsg !== errUi.invalidResponse) {
          throw new Error(fallbackMsg);
        }
        if (reasonError instanceof Error && reasonError.message && !/unknown\s*error/i.test(reasonError.message)) {
          throw new Error(normalizeUserFacingError(reasonError.message, undefined, undefined, language));
        }
        throw new Error(fallbackMsg);
      }
      const data: any = await resp.json().catch(() => ({}));
      if (data?.error) {
        throw new Error(normalizeUserFacingError(data.error, undefined, undefined, language));
      }
      const text = String(data?.text || '');
      const thought = String(data?.thought || '');
      const sources = Array.isArray(data?.sources) ? data.sources : [];
      if (!text.trim() && sources.length === 0) {
        if (reasonError instanceof Error && reasonError.message) {
          throw new Error(normalizeUserFacingError(reasonError.message, undefined, undefined, language));
        }
        throw new Error(errUi.emptyStream);
      }
      return { text, thought, sources };
    };

    let receivedTextOrSource = false;
    let streamFailure: unknown = null;

    try {
      const response = await fetchWithTransientRetry('/api/v2/kernel/neural-matrix-compute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          config: { ...(config || {}), autoModelRouting: true },
          mode,
          model,
          language,
          webSearch: Boolean(config?.enableSearch || config?.enableDeepSearch),
        }),
        signal
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(parseHttpErrorMessage(response.status, response.statusText, errText, language));
      }

      const reader = response.body?.getReader?.();
      if (!reader) {
        const rawFallback = await response.text();
        let gotFallback = false;
        for (const line of rawFallback.split(/\r?\n/)) {
          const parsed = parseSseLine(line);
          if (!parsed) continue;
          if (parsed.done) break;
          if (parsed.error) throw new Error(parsed.error);
          if (parsed.text || (parsed.sources && parsed.sources.length > 0)) {
            gotFallback = true;
            receivedTextOrSource = true;
          }
          if (parsed.text || parsed.thought || (parsed.sources && parsed.sources.length > 0)) {
            yield {
              text: parsed.text || '',
              thought: parsed.thought || '',
              sources: parsed.sources || []
            };
          }
        }
        if (!gotFallback) {
          throw new Error(errUi.emptyStream);
        }
        return;
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let receivedAnyChunk = false;

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || "";

          for (const line of lines) {
            const parsed = parseSseLine(line);
            if (!parsed) continue;
            if (parsed.done) {
              if (!receivedAnyChunk) {
                throw new Error(errUi.emptyStream);
              }
              return;
            }
            if (parsed.error) {
              throw new Error(parsed.error);
            }
            if (parsed.text || (parsed.sources && parsed.sources.length > 0)) {
              receivedTextOrSource = true;
            }
            if (parsed.text || parsed.thought || (parsed.sources && parsed.sources.length > 0)) {
              receivedAnyChunk = true;
            }
            yield {
              text: parsed.text || '',
              thought: parsed.thought || '',
              sources: parsed.sources || []
            };
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          const trailingLines = buffer.split(/\r?\n/);
          for (const line of trailingLines) {
            const parsed = parseSseLine(line);
            if (!parsed) continue;
            if (parsed.done) {
              if (!receivedAnyChunk) {
                throw new Error(errUi.emptyStream);
              }
              return;
            }
            if (parsed.error) {
              throw new Error(parsed.error);
            }
            if (parsed.text || (parsed.sources && parsed.sources.length > 0)) {
              receivedTextOrSource = true;
            }
            if (parsed.text || parsed.thought || (parsed.sources && parsed.sources.length > 0)) {
              receivedAnyChunk = true;
            }
            yield {
              text: parsed.text || '',
              thought: parsed.thought || '',
              sources: parsed.sources || []
            };
          }
        }

        if (!receivedAnyChunk) {
          throw new Error(errUi.emptyStream);
        }
        return;
      } finally {
        reader.releaseLock();
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      streamFailure = err;
    }

    // Automatic non-stream JSON fallback when deployed proxy/SSE fails before real output begins
    if (streamFailure && !receivedTextOrSource) {
      const msgStr = String((streamFailure as any)?.message || '');
      const msgLower = msgStr.toLowerCase();
      const isGenericInvalid = msgStr === errUi.invalidResponse;
      const hasAuthOrKeyIssue =
        msgLower.includes('_key') ||
        msgLower.includes('biến môi trường') ||
        msgLower.includes('unconfigured') ||
        msgLower.includes('401') ||
        msgLower.includes('403') ||
        (/\bkey\b/.test(msgLower) &&
          (msgLower.includes('invalid') || msgLower.includes('missing') || msgLower.includes('denied')));
      const shouldSkipFallback =
        !isGenericInvalid &&
        (msgLower.includes('404') ||
          hasAuthOrKeyIssue ||
          msgLower.includes('quota') ||
          msgLower.includes('429'));
      if (shouldSkipFallback) {
        throw new Error(normalizeUserFacingError((streamFailure as any)?.message, undefined, undefined, language));
      }
      try {
        const fallbackResult = await runSingleShotFallback(streamFailure);
        yield fallbackResult;
        return;
      } catch (fallbackErr: any) {
        if (fallbackErr?.name === 'AbortError' || signal?.aborted) {
          throw fallbackErr;
        }
        throw new Error(normalizeUserFacingError(fallbackErr?.message || (streamFailure as any)?.message, undefined, undefined, language));
      }
    }

    if (streamFailure) {
      throw new Error(normalizeUserFacingError((streamFailure as any)?.message, undefined, undefined, language));
    }
  }

  async generateResponse(contents: any[], config: any, mode: AIMode, model: string = 'themaster-core', language: string = 'Vietnamese') {
    let response: Response;
    try {
      response = await fetchWithTransientRetry('/api/v2/kernel/cognitive-tensor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, config: { ...(config || {}), autoModelRouting: true }, mode, model, language })
      });
    } catch (networkErr: any) {
      throw new Error(normalizeUserFacingError(networkErr?.message, undefined, undefined, language));
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(parseHttpErrorMessage(response.status, response.statusText, errText, language));
    }

    return await response.json();
  }
}
