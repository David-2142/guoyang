// 목업 데이터: 커뮤니티 질문과 알림은 아직 서버 기능이 없어 화면 시연용 예시를 쓴다.

export const MOCK_QUESTIONS = [
  {id:1, cat:'캠퍼스', title:'How do I get my student ID card reissued?', body:'I lost my student ID card last week. Where should I go and what do I need to bring?', lang:'en',
   tTitle:'학생증은 어떻게 재발급받나요?', tBody:'지난주에 학생증을 잃어버렸어요. 어디로 가야 하고 무엇을 가져가야 하나요?',
   status:'done', priv:false, mine:true, age:'',
   answer:{by:'학생 도우미', text:"학생증 재발급은 [담당 부서]에서 신청할 수 있어요. '학업' 카테고리의 '학생증·학교 플랫폼 문제' 가이드도 확인해 주세요."}},
  {id:2, cat:'주거', title:'기숙사 세탁실은 몇 시까지 쓸 수 있나요?', body:'저녁 늦게 세탁하고 싶은데 이용 시간이 궁금해요.', lang:'ko',
   status:'solved', priv:false, mine:false, age:'',
   answer:{by:'직원', text:"세탁실 이용 시간은 [기숙사 운영 시간]이에요. 자세한 내용은 '주거' 가이드를 확인해 주세요."}},
  {id:3, cat:'학업', title:'수강신청 장바구니는 언제 열리나요?', body:'처음이라 수강신청 일정을 잘 모르겠어요.', lang:'ko', status:'wait', priv:false, mine:false, age:'3일째 답변 없음'},
  {id:4, cat:'건강', title:'건강보험 고지서를 받지 못했어요', body:'이번 달 고지서가 오지 않았는데 어떻게 확인하나요?', lang:'ko', status:'wait', priv:true, mine:true, age:'1일 전'}
];

export const MOCK_NOTIFS = [
  {title:'질문에 답변이 등록됐어요', sub:'How do I get my student ID card reissued?', kind:'답변 알림', unread:true, go:{q:1}},
  {title:'3일 후 수강신청 기간이 시작돼요', sub:'[수강신청 기간] · 관련 가이드 보기', kind:'학사 일정 알림', unread:true, go:{guide:'school.course'}},
  {title:'질문에 답변이 등록됐어요', sub:'기숙사 세탁실은 몇 시까지 쓸 수 있나요?', kind:'답변 알림', unread:false, go:{q:2}}
];
