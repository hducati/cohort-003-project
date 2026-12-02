# Project instructions

## Function parameters

- When a function takes multiple inputs, pass them in a single object with named properties instead of separate positional arguments. This is especially important for identifiers such as `user_id` and `post_id`, which are easy to swap accidentally.
- Access the inputs through the parameter object (for example, `params.user_id` and `params.post_id`). Follow this convention when creating or changing function signatures, and update their call sites accordingly.

Bad practice — separate positional arguments:

```javascript
function getPost(user_id, post_id) {
  return posts.find(post => post.user_id === user_id && post.id === post_id);
}

getPost(user_id, post_id);
```

Good practice — a single object with named properties:

```javascript
function getPost(params) {
  return posts.find(
    post => post.user_id === params.user_id && post.id === params.post_id
  );
}

getPost({ user_id, post_id });
```

## Service tests

- Every service must have automated tests covering its behavior.
- When creating or modifying a service, add or update its tests to cover the affected behavior, including relevant error cases, and run them before considering the work complete.
