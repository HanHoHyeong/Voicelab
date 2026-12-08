import { readLocal, writeLocal } from './practice-data.js';

const reviewPrefix = 'voicelab.coaching-review.v1.';
const dateFormat = new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium'});
const songPrefix = title => reviewPrefix + encodeURIComponent(title.normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase('ko-KR')) + ':';
const reviewerKey = profile => profile ? 'profile.' + encodeURIComponent(profile.id) : 'guest';
const validRating = rating => Number.isInteger(rating) && rating >= 1 && rating <= 5;

function reviewsFor(prefix) {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(prefix))
      .map(key => readLocal(key,null))
      .filter(review => validRating(review?.rating) && typeof review.body === 'string' &&
        typeof review.author === 'string' && Number.isFinite(Date.parse(review.date)))
      .sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
  } catch {
    return [];
  }
}

function reviewItem(review) {
  const item = document.createElement('li');
  const header = document.createElement('div');
  header.className = 'review-item-meta';
  const author = document.createElement('strong');
  author.textContent = review.author;
  const stars = document.createElement('span');
  stars.className = 'review-stars';
  stars.setAttribute('aria-hidden','true');
  stars.textContent = '★'.repeat(review.rating) + '☆'.repeat(5-review.rating);
  const rating = document.createElement('span');
  rating.className = 'sr-only';
  rating.textContent = review.rating + '점';
  const date = document.createElement('time');
  date.dateTime = review.date;
  date.textContent = dateFormat.format(new Date(review.date));
  header.append(author,stars,rating,date);
  item.append(header);
  if (review.body) {
    const body = document.createElement('p');
    body.textContent = review.body;
    item.append(body);
  }
  return item;
}

export function initCoachingReviews(getProfile) {
  const panel = document.querySelector('#coaching-reviews');
  const summary = document.querySelector('#review-summary');
  const list = document.querySelector('#review-list');
  const empty = document.querySelector('#review-empty');
  const form = document.querySelector('#review-form');
  const submit = document.querySelector('#review-submit');
  const status = document.querySelector('#review-status');
  let prefix = '';
  let currentKey = '';

  function renderList() {
    const reviews = reviewsFor(prefix);
    const average = reviews.reduce((sum,review) => sum + review.rating,0) / reviews.length;
    const withText = reviews.filter(review => review.body).length;
    summary.textContent = reviews.length
      ? '평균 ' + average.toFixed(1) + ' / 5 · 별점 ' + reviews.length + '개 · 후기 ' + withText + '개'
      : '등록된 별점이 없어요';
    empty.hidden = reviews.length > 0;
    list.replaceChildren(...reviews.map(reviewItem));
  }

  function loadForm() {
    const saved = currentKey && readLocal(currentKey,null);
    form.reset();
    if (validRating(saved?.rating)) form.elements.rating.value = String(saved.rating);
    form.elements.body.value = typeof saved?.body === 'string' ? saved.body : '';
    submit.textContent = saved ? '수정 저장' : '평가 등록';
    status.textContent = '';
  }

  form.addEventListener('submit',event => {
    event.preventDefault();
    if (!prefix || panel.hidden) return;
    const profile = getProfile();
    const key = prefix + reviewerKey(profile);
    if (key !== currentKey) return;
    const rating = Number(form.elements.rating.value);
    const body = form.elements.body.value.trim();
    if (!validRating(rating) || body.length > 600) {
      status.textContent = '별점을 선택하고 후기는 600자 이내로 적어 주세요';
      return;
    }
    const existing = readLocal(key,null);
    const review = {rating,body,author:profile?.name || '게스트',date:new Date().toISOString()};
    if (!writeLocal(key,review)) {
      status.textContent = '후기를 이 브라우저에 저장할 수 없어요';
      return;
    }
    loadForm();
    renderList();
    status.textContent = existing ? '평가를 수정했어요' : '평가를 등록했어요';
  });

  window.addEventListener('storage',event => {
    if (prefix && (event.key === null || event.key.startsWith(prefix))) renderList();
  });

  return {
    show(song,visible) {
      panel.hidden = !song || !visible;
      prefix = song ? songPrefix(song) : '';
      const key = prefix ? prefix + reviewerKey(getProfile()) : '';
      if (key !== currentKey) {
        currentKey = key;
        loadForm();
      }
      if (!panel.hidden) renderList();
    },
  };
}
